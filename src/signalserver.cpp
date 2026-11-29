// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#include "signalserver.hpp"
#include "connection.hpp"

#include <chiaki/remote/holepunch.h>
#include "hex.hpp"

#include <algorithm>
#include <cctype>
#include <filesystem>

namespace bridge {

using nlohmann::json;

static bool IsIPv4(const std::string &s)
{
	int parts = 0, digits = 0, value = 0;
	for(char c : s)
	{
		if(c == '.')
		{
			if(!digits || value > 255)
				return false;
			parts++;
			digits = value = 0;
		}
		else if(std::isdigit(static_cast<unsigned char>(c)))
		{
			value = value * 10 + (c - '0');
			if(++digits > 3)
				return false;
		}
		else
			return false;
	}
	return parts == 3 && digits && value <= 255;
}

json BuildHostList(const std::vector<DiscoveredHost> &discovered, const std::vector<RegisteredHost> &registered,
	const std::vector<std::string> &manual)
{
	json list = json::array();
	std::set<std::string> seen;
	for(const auto &d : discovered)
	{
		bool reg = std::any_of(registered.begin(), registered.end(), [&](const RegisteredHost &r) { return r.id == d.id; });
		json h = {{"id", d.id}, {"nickname", d.nickname}, {"address", d.address}, {"state", d.state},
			{"registered", reg}, {"target", d.ps5 ? "ps5" : "ps4"},
			{"manual", std::find(manual.begin(), manual.end(), d.address) != manual.end()}};
		if(!d.running_app.empty())
			h["runningApp"] = d.running_app;
		list.push_back(h);
		seen.insert(d.id);
	}
	// FS-02 A2: registered but not answering → "unknown", with its last address.
	for(const auto &r : registered)
	{
		if(seen.count(r.id))
			continue;
		list.push_back({{"id", r.id}, {"nickname", r.nickname}, {"address", r.last_address}, {"state", "unknown"},
			{"registered", true}, {"target", r.IsPs5() ? "ps5" : "ps4"},
			{"manual", std::find(manual.begin(), manual.end(), r.last_address) != manual.end()}});
	}
	return list;
}

json SignalServer::PsnStatus() const
{
	auto t = psn.Get();
	json st = {{"type", "psn.status"}, {"linked", t.has_value()}};
	if(t)
		st["accountId"] = t->account_id;
	return st;
}

// chiaki_holepunch_list_devices (as chiaki-ng's QmlBackend::updatePsnHostsThread): the PS5s of
// the account with remote play on. Blocking HTTP.
bool SignalServer::ListPsnDevices(const std::string &token, json &out, std::string *error)
{
	ChiakiHolepunchDeviceInfo *devs = nullptr;
	size_t n = 0;
	ChiakiErrorCode err = CHIAKI_ERR_UNKNOWN;
	for(int i = 0; i < 3 && err != CHIAKI_ERR_SUCCESS; i++)
		err = chiaki_holepunch_list_devices(token.c_str(), CHIAKI_HOLEPUNCH_CONSOLE_TYPE_PS5, &devs, &n, log);
	if(err != CHIAKI_ERR_SUCCESS)
	{
		if(error)
			*error = "PlayStation Network no devolvió las consolas de la cuenta.";
		return false;
	}
	for(size_t i = 0; i < n; i++)
		out.push_back({{"duid", HexEncode(devs[i].device_uid, sizeof(devs[i].device_uid))}, {"name", std::string(devs[i].device_name)},
			{"remotePlay", devs[i].remoteplay_enabled}});
	chiaki_holepunch_free_device_list(&devs);
	return true;
}

// The console's PSN device id: matched by name with the registered console, as chiaki-ng does.
std::optional<std::string> SignalServer::PsnDuidFor(const std::string &token, const std::string &nickname, std::string *error)
{
	json devices = json::array();
	if(!ListPsnDevices(token, devices, error))
		return std::nullopt;
	std::optional<std::string> only;
	int with_remote_play = 0;
	for(const auto &d : devices)
	{
		if(!d.value("remotePlay", false))
			continue;
		with_remote_play++;
		only = d.value("duid", std::string());
		if(d.value("name", std::string()) == nickname)
			return d.value("duid", std::string());
	}
	if(with_remote_play == 1)
		return only; // renamed console: the account has just one
	if(error)
		*error = with_remote_play ? "La consola \"" + nickname + "\" no está en tu cuenta de PlayStation con el nombre con que se registró."
								  : "Tu cuenta de PlayStation no tiene ningún PS5 con Uso a distancia activado.";
	return std::nullopt;
}

// Each console's connection mode (FS-17), so the card can say which path it will use.
json SignalServer::WithConnectionModes(json list) const
{
	for(auto &h : list)
		h["connectionMode"] = settings.Get(h.value("id", std::string())).connection_mode;
	return list;
}

SignalServer::SignalServer(Config cfg, ChiakiLog *log)
	: config(std::move(cfg)), log(log),
	  hosts((std::filesystem::path(config.data_dir) / "hosts.json").string()),
	  settings((std::filesystem::path(config.data_dir) / "settings.json").string()),
	  usage((std::filesystem::path(config.data_dir) / "usage.json").string()),
	  tailscale(config.tailscale_bin),
	  discovery(log, [this](const std::vector<DiscoveredHost> &) { Post([this]() { PushHosts(); }); }),
	  regist(log),
	  psn((std::filesystem::path(config.data_dir) / "psn.json").string())
{
	psn.Load();
}

SignalServer::~SignalServer() { Stop(); }

bool SignalServer::Start()
{
	if(!hosts.Load())
		CHIAKI_LOGW(log, "hosts.json is corrupt; starting empty");
	if(!settings.Load())
		CHIAKI_LOGW(log, "settings.json is invalid; using defaults");
	if(!usage.Load())
		CHIAKI_LOGW(log, "usage.json is invalid; data usage starts from zero");

	worker = std::thread(&SignalServer::WorkerLoop, this);

	auto manual = hosts.ManualAddresses();
	for(const auto &a : config.manual_hosts)
		if(std::find(manual.begin(), manual.end(), a) == manual.end())
			manual.push_back(a);
	for(const auto &h : hosts.Hosts())
		if(!h.last_address.empty() && std::find(manual.begin(), manual.end(), h.last_address) == manual.end())
			manual.push_back(h.last_address); // registered consoles are always probed by unicast
	discovery.Start(true, manual);

	rtc::WebSocketServer::Configuration wsc;
	wsc.port = config.signal_port;
	wsc.enableTls = false; // TLS ends at nginx / tailscale serve (TS-06)
	wsc.bindAddress = config.signal_bind;
	wsc.maxMessageSize = 256 * 1024;
	try
	{
		server = std::make_unique<rtc::WebSocketServer>(wsc);
	}
	catch(const std::exception &e)
	{
		CHIAKI_LOGE(log, "Cannot listen on %s:%u: %s", config.signal_bind.c_str(), config.signal_port, e.what());
		return false;
	}
	server->onClient([this](Ws ws) { OnClient(ws); });
	CHIAKI_LOGI(log, "Signaling on ws://%s:%u/signal", config.signal_bind.c_str(), config.signal_port);
	return true;
}

void SignalServer::Stop()
{
	if(server)
	{
		server->stop();
		server.reset();
	}
	{
		std::lock_guard<std::mutex> lock(clients_mutex);
		for(auto &c : clients)
			c->resetCallbacks();
		clients.clear();
	}
	{
		std::lock_guard<std::mutex> lock(queue_mutex);
		if(stopping)
			return;
		queue.push_back([this]() { StopSession(false); session.reset(); });
		stopping = true;
	}
	queue_cv.notify_all();
	if(worker.joinable())
		worker.join();
	discovery.Stop();
}

void SignalServer::Post(std::function<void()> task)
{
	{
		std::lock_guard<std::mutex> lock(queue_mutex);
		if(stopping)
			return;
		queue.push_back(std::move(task));
	}
	queue_cv.notify_one();
}

void SignalServer::WorkerLoop()
{
	for(;;)
	{
		std::function<void()> task;
		{
			std::unique_lock<std::mutex> lock(queue_mutex);
			queue_cv.wait(lock, [this]() { return stopping || !queue.empty(); });
			if(queue.empty())
				return;
			task = std::move(queue.front());
			queue.pop_front();
		}
		try
		{
			task();
		}
		catch(const std::exception &e)
		{
			CHIAKI_LOGE(log, "Worker task failed: %s", e.what());
		}
	}
}

void SignalServer::OnClient(Ws ws)
{
	auto addr = ws->remoteAddress().value_or("?");
	ws->onOpen([this, ws, addr]() {
		CHIAKI_LOGI(log, "Client connected: %s", addr.c_str());
		{
			std::lock_guard<std::mutex> lock(clients_mutex);
			clients.insert(ws);
		}
		Post([this, ws]() {
			Send(ws, {{"type", "hello"}, {"version", CHIAKI_WEB_VERSION}});
			PushHosts();
		});
	});
	ws->onClosed([this, ws, addr]() {
		CHIAKI_LOGI(log, "Client disconnected: %s", addr.c_str());
		{
			std::lock_guard<std::mutex> lock(clients_mutex);
			clients.erase(ws);
		}
		// FS-04 CA-04.7: losing the signaling socket ends the session it owns.
		Post([this, ws]() {
			if(session && session_owner == ws)
				StopSession(false);
		});
	});
	ws->onError([this, addr](std::string e) { CHIAKI_LOGW(log, "WebSocket %s error: %s", addr.c_str(), e.c_str()); });
	ws->onMessage([](rtc::binary) {}, [this, ws](rtc::string text) { Post([this, ws, text]() { OnMessage(ws, text); }); });
}

void SignalServer::Send(const Ws &ws, const json &j)
{
	if(!ws || !ws->isOpen())
		return;
	try
	{
		ws->send(j.dump());
	}
	catch(const std::exception &e)
	{
		CHIAKI_LOGW(log, "WebSocket send failed: %s", e.what());
	}
}

void SignalServer::Broadcast(const json &j)
{
	std::set<Ws> copy;
	{
		std::lock_guard<std::mutex> lock(clients_mutex);
		copy = clients;
	}
	for(const auto &c : copy)
		Send(c, j);
}

void SignalServer::Reply(const Ws &ws, const json &req, json j)
{
	if(req.contains("id"))
		j["id"] = req["id"];
	Send(ws, j);
}

void SignalServer::Error(const Ws &ws, const json &req, const std::string &code, const std::string &message)
{
	Reply(ws, req, {{"type", "error"}, {"code", code}, {"message", message}});
}

void SignalServer::PushHosts()
{
	auto discovered = discovery.Hosts();
	for(const auto &d : discovered)
		hosts.SetLastAddress(d.id, d.address);
	Broadcast({{"type", "hosts.updated"}, {"hosts", WithConnectionModes(BuildHostList(discovered, hosts.Hosts(), hosts.ManualAddresses()))}});
}

std::string SignalServer::AddressFor(const RegisteredHost &h)
{
	for(const auto &d : discovery.Hosts())
		if(d.id == h.id && !d.address.empty())
			return d.address;
	return h.last_address;
}

void SignalServer::OnMessage(const Ws &ws, const std::string &text)
{
	json req = json::parse(text, nullptr, false);
	if(req.is_discarded() || !req.is_object() || !req.contains("type") || !req["type"].is_string())
	{
		Error(ws, json::object(), "bad_request", "invalid JSON message");
		return;
	}
	const std::string type = req["type"];

	if(type == "hosts.list")
	{
		Reply(ws, req, {{"type", "hosts.updated"},
			{"hosts", WithConnectionModes(BuildHostList(discovery.Hosts(), hosts.Hosts(), hosts.ManualAddresses()))}});
	}
	else if(type == "hosts.add")
	{
		std::string address = req.value("address", std::string());
		if(!IsIPv4(address))
			return Error(ws, req, "bad_address", "address must be an IPv4 address");
		hosts.AddManualAddress(address);
		discovery.AddAddress(address);
		Reply(ws, req, {{"type", "hosts.added"}, {"address", address}});
		PushHosts();
	}
	else if(type == "hosts.remove")
	{
		std::string address = req.value("address", std::string());
		hosts.RemoveManualAddress(address);
		if(!hosts.FindByAddress(address))
			discovery.RemoveAddress(address);
		Reply(ws, req, {{"type", "hosts.removed"}, {"address", address}});
		PushHosts();
	}
	else if(type == "hosts.wake")
	{
		auto h = hosts.Find(req.value("hostId", std::string()));
		if(!h)
			return Error(ws, req, "not_registered", "Solo se pueden despertar consolas registradas.");
		auto cred = h->WakeCredential();
		std::string address = AddressFor(*h);
		if(!cred || address.empty())
			return Error(ws, req, "wake_failed", "La consola no tiene una dirección o clave válida.");
		if(!discovery.Wake(address, *cred, h->IsPs5()))
			return Error(ws, req, "wake_failed", "No se pudo enviar la señal de encendido.");
		Reply(ws, req, {{"type", "hosts.wake_sent"}, {"hostId", h->id}});
	}
	else if(type == "hosts.forget")
	{
		std::string id = req.value("hostId", std::string());
		if(session && session_owner && hosts.Find(id))
			StopSession(false);
		if(!hosts.Remove(id))
			return Error(ws, req, "not_found", "Consola no encontrada.");
		settings.ClearHost(id);
		usage.Remove(id);
		Reply(ws, req, {{"type", "hosts.forgotten"}, {"hostId", id}});
		PushHosts();
	}
	else if(type == "regist.start")
	{
		std::string address = req.value("address", std::string());
		std::string pin = req.value("pin", std::string());
		std::string account = req.value("psnAccountId", std::string());
		if(!IsIPv4(address))
			return Error(ws, req, "bad_address", "Dirección inválida.");
		if(pin.size() != 8 || !std::all_of(pin.begin(), pin.end(), [](char c) { return c >= '0' && c <= '9'; }))
			return Error(ws, req, "bad_pin", "El PIN debe tener 8 dígitos.");
		auto acc = Base64Decode(account);
		if(!acc || acc->size() != CHIAKI_PSN_ACCOUNT_ID_SIZE)
			return Error(ws, req, "bad_account", "El ID de cuenta PSN debe ser un base64 de 8 bytes.");
		std::array<uint8_t, CHIAKI_PSN_ACCOUNT_ID_SIZE> acc_arr{};
		std::copy(acc->begin(), acc->end(), acc_arr.begin());
		json req_copy = req;
		bool ok = regist.Start(address, static_cast<uint32_t>(std::stoul(pin)), acc_arr, true,
			[this, ws, req_copy, acc_arr, address](const RegistResult &r) {
				Post([this, ws, req_copy, acc_arr, address, r]() {
					if(!r.ok || !r.host)
					{
						Reply(ws, req_copy, {{"type", "regist.result"}, {"ok", false}, {"error", r.error}});
						return;
					}
					RegisteredHost h = *r.host;
					h.psn_account_id = acc_arr; // FS-03 R3
					hosts.Upsert(h);
					hosts.AddManualAddress(address);
					discovery.AddAddress(address);
					CHIAKI_LOGI(log, "Registered %s (%s)", h.nickname.c_str(), h.id.c_str());
					Reply(ws, req_copy, {{"type", "regist.result"}, {"ok", true}, {"hostId", h.id}});
					PushHosts();
				});
			});
		if(!ok)
			return Error(ws, req, "regist_busy", "Ya hay un registro en curso o no se pudo iniciar.");
	}
	else if(type == "settings.get" || type == "settings.set" || type == "settings.reset")
	{
		// Without hostId: the defaults. With hostId: that console's effective settings
		// (`custom` says whether it has its own or follows the defaults).
		const std::string host_id = req.value("hostId", std::string());
		if(!host_id.empty() && !hosts.Find(host_id))
			return Error(ws, req, "not_found", "Consola no encontrada.");
		if(type == "settings.set")
		{
			StreamSettings s = host_id.empty() ? settings.Get() : settings.Get(host_id);
			if(auto err = SettingsFromJson(req.value("settings", json::object()), s))
				return Error(ws, req, "bad_settings", *err);
			if(host_id.empty())
				settings.Set(s);
			else
				settings.SetHost(host_id, s);
		}
		else if(type == "settings.reset")
		{
			if(host_id.empty())
				return Error(ws, req, "bad_request", "settings.reset requiere hostId.");
			settings.ClearHost(host_id);
		}
		json reply = {{"type", "settings"}};
		if(host_id.empty())
			reply["settings"] = SettingsToJson(settings.Get());
		else
		{
			reply["settings"] = SettingsToJson(settings.Get(host_id));
			reply["hostId"] = host_id;
			reply["custom"] = settings.HasHost(host_id);
		}
		Reply(ws, req, reply);
	}
	else if(type == "usage.get" || type == "usage.reset" || type == "usage.tag")
	{
		const std::string host_id = req.value("hostId", std::string());
		if(!hosts.Find(host_id))
			return Error(ws, req, "not_found", "Consola no encontrada.");
		if(type == "usage.reset")
			usage.Reset(host_id);
		else if(type == "usage.tag")
		{
			// The player's answer to "¿Wi-Fi o datos móviles?" at the end of a session.
			const std::string network = req.value("network", std::string());
			if(!IsNetwork(network))
				return Error(ws, req, "bad_request", "network debe ser wifi o mobile.");
			const auto &sid = req.contains("sessionId") ? req["sessionId"] : json();
			if(!sid.is_number_integer() || !usage.Tag(host_id, sid.get<int64_t>(), network))
				return Error(ws, req, "not_found", "Sesión no encontrada en el historial.");
		}
		json reply = UsageToJson(usage.Get(host_id), UsageStore::LocalMonth(std::chrono::system_clock::now()));
		reply["type"] = "usage";
		reply["hostId"] = host_id;
		Reply(ws, req, reply);
	}
	else if(type == "session.start")
	{
		StartSession(ws, req);
	}
	else if(type == "psn.status")
	{
		Reply(ws, req, PsnStatus());
	}
	else if(type == "psn.login_url")
	{
		Reply(ws, req, {{"type", "psn.login_url"}, {"url", PsnLoginUrl()}});
	}
	else if(type == "psn.link")
	{
		std::string url = req.value("redirectUrl", std::string());
		if(!PsnCodeFromRedirect(url))
			return Error(ws, req, "bad_redirect",
				"Esa no es la dirección de PlayStation con el código. Copia la dirección completa de la página a la que llegas tras iniciar sesión.");
		json rq = req;
		std::thread([this, ws, rq, url]() {
			std::string err;
			bool ok = psn.Link(url, &err);
			Post([this, ws, rq, ok, err]() {
				if(!ok)
					return Error(ws, rq, "psn_link_failed", err);
				CHIAKI_LOGI(log, "PSN account linked");
				json st = PsnStatus();
				st["type"] = "psn.linked";
				Reply(ws, rq, st);
			});
		}).detach();
	}
	else if(type == "psn.unlink")
	{
		psn.Clear();
		CHIAKI_LOGI(log, "PSN account unlinked");
		Reply(ws, req, PsnStatus());
	}
	else if(type == "psn.devices")
	{
		json rq = req;
		std::thread([this, ws, rq]() {
			std::string err;
			json devices = json::array();
			bool ok = false;
			if(auto token = psn.AccessToken(&err))
				ok = ListPsnDevices(*token, devices, &err);
			Post([this, ws, rq, ok, devices, err]() {
				if(!ok)
					return Error(ws, rq, "psn_devices_failed", err);
				json out = json::array();
				for(auto d : devices)
				{
					if(auto h = hosts.FindByNickname(d.value("name", std::string())))
						d["hostId"] = h->id;
					out.push_back(d);
				}
				Reply(ws, rq, {{"type", "psn.devices"}, {"devices", out}});
			});
		}).detach();
	}
	else if(type == "sdp.answer")
	{
		if(session && session_owner == ws)
			session->OnRemoteAnswer(req.value("sdp", std::string()));
	}
	else if(type == "ice.candidate")
	{
		if(session && session_owner == ws)
			session->OnRemoteCandidate(req.value("candidate", std::string()), req.value("mid", std::string()));
	}
	else if(type == "session.pin")
	{
		if(session && session_owner == ws)
			session->SetLoginPin(req.value("pin", std::string()));
	}
	else if(type == "session.stop")
	{
		if(session && session_owner == ws)
			StopSession(req.value("sleep", false));
	}
	else
		Error(ws, req, "unknown_type", "unknown message type: " + type);
}

void SignalServer::StartSession(const Ws &ws, const json &req)
{
	if(session)
		return Error(ws, req, "session_active", "Ya hay una sesión activa."); // FS-04 R1
	auto h = hosts.Find(req.value("hostId", std::string()));
	if(!h)
		return Error(ws, req, "not_registered", "La consola no está registrada.");
	// Connection mode (FS-17, TS-19): from the request, else the console's setting.
	const StreamSettings host_settings = settings.Get(h->id);
	std::string mode = req.value("connection", host_settings.connection_mode);
	if(!IsConnectionMode(mode))
		return Error(ws, req, "bad_connection", "Modo de conexión desconocido.");
	std::string plan_error;
	auto plan = PlanConnection(mode, config.bind_ip, config.announce_ip, config.lan_ip, &plan_error);
	if(!plan)
		return Error(ws, req, "connection_unavailable", plan_error);

	if(mode == "internet")
	{
		// The token refresh and the console's PSN device id need HTTP: off the loop.
		if(psn_resolving)
			return Error(ws, req, "session_active", "Ya hay una conexión por internet en curso.");
		psn_resolving = true;
		RegisteredHost host = *h;
		json rq = req;
		ConnectionPlan pl = *plan;
		std::thread([this, ws, rq, host, pl, host_settings]() {
			std::string err;
			auto token = psn.AccessToken(&err);
			std::optional<std::string> duid;
			if(token)
				duid = PsnDuidFor(*token, host.nickname, &err);
			Post([this, ws, rq, host, pl, host_settings, token, duid, err]() {
				psn_resolving = false;
				if(!token || !duid)
					return Error(ws, rq, "internet_failed", err);
				auto t = psn.Get();
				PsnConnect pc{*token, *duid, t ? t->account_id : std::string(), host_settings.port_guessing};
				LaunchSession(ws, rq, host, "", pl, host_settings, &pc);
			});
		}).detach();
		return;
	}

	std::string address = AddressFor(*h);
	if(address.empty())
		return Error(ws, req, "no_address", "No se conoce la dirección de la consola.");
	LaunchSession(ws, req, *h, address, *plan, host_settings, nullptr);
}

void SignalServer::LaunchSession(const Ws &ws, const json &req, const RegisteredHost &host, const std::string &address,
	const ConnectionPlan &plan, const StreamSettings &host_settings, const PsnConnect *psn_connect)
{
	if(session)
		return Error(ws, req, "session_active", "Ya hay una sesión activa.");
	const RegisteredHost *h = &host;
	uint64_t gen = ++session_generation;
	PeerOptions po;
	po.bind_ip = plan.bind_ip;
	po.announce_ip = plan.announce_ip;
	po.allowed_ips = plan.allowed_ips;
	po.lan_ip = config.lan_ip;
	po.port_min = config.rtc_port_min;
	po.port_max = config.rtc_port_max;

	SessionEvents ev;
	ev.on_local_description = [this, ws](const std::string &type, const std::string &sdp) {
		Send(ws, {{"type", type == "offer" ? "sdp.offer" : "sdp.answer"}, {"sdp", sdp}});
	};
	ev.on_local_candidate = [this, ws](const std::string &c, const std::string &mid) {
		Send(ws, {{"type", "ice.candidate"}, {"candidate", c}, {"mid", mid}});
	};
	ev.on_state = [this, ws](const std::string &s) { Send(ws, {{"type", "session.state"}, {"state", s}}); };
	ev.on_pin_request = [this, ws](bool incorrect) { Send(ws, {{"type", "session.pin_request"}, {"incorrect", incorrect}}); };
	ev.on_ended = [this, gen](const std::string &reason, const std::string &text) {
		Post([this, gen, reason, text]() { EndSession(gen, reason, text, true); });
	};

	session = std::make_unique<StreamSession>(log, po, &tailscale, ev);
	session_owner = ws;
	session_host_id = h->id;
	session_started_at = std::chrono::system_clock::now();
	std::string error;
	if(!session->Start(*h, address, host_settings, &error, psn_connect))
	{
		session.reset();
		session_owner.reset();
		return Error(ws, req, "session_failed", error);
	}
	json started = {{"type", "session.started"}, {"hostId", h->id}};
	if(psn_connect)
		started["connection"] = "internet"; // the browser waits longer for the video
	Reply(ws, req, started);
}

void SignalServer::StopSession(bool sleep)
{
	if(!session)
		return;
	session->Stop(sleep);
	// Destroy now: the QUIT event's EndSession then finds a newer generation and only notifies.
	uint64_t gen = session_generation;
	EndSession(gen, "stopped", "Sesión detenida.", true);
}

void SignalServer::EndSession(uint64_t generation, const std::string &reason, const std::string &text, bool notify)
{
	if(!session || generation != session_generation)
		return;
	Ws owner = session_owner;
	const uint64_t used = session->Usage().Total();
	session.reset(); // joins the chiaki session threads
	// History entry for the data-usage page; the browser then asks "Wi-Fi o datos" (usage.tag).
	json ended = {{"type", "session.ended"}, {"reason", reason}, {"reasonText", text}};
	if(used > 0 && !session_host_id.empty())
	{
		const auto now = std::chrono::system_clock::now();
		const int64_t sid = usage.Record(session_host_id, used, session_started_at, now);
		const auto secs = std::chrono::duration_cast<std::chrono::seconds>(now - session_started_at).count();
		ended["usage"] = {{"hostId", session_host_id}, {"sessionId", sid}, {"bytes", used}, {"seconds", secs}};
		CHIAKI_LOGI(log, "Session data usage: %.1f MB in %lld s", static_cast<double>(used) / 1e6, static_cast<long long>(secs));
	}
	session_host_id.clear();
	session_owner.reset();
	session_generation++;
	if(notify && owner)
	{
		Send(owner, {{"type", "session.state"}, {"state", "ended"}});
		Send(owner, ended);
	}
	CHIAKI_LOGI(log, "Session ended (%s)", reason.c_str());
}

} // namespace bridge
