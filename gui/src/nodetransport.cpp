// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL

#include "nodetransport.h"
#include "nodeprotocol.h"

#include <chiaki/audio.h>
#include <chiaki/video.h>

#include <rtc/rtc.hpp>
#include <json-c/json_object.h>
#include <json-c/json_tokener.h>

#include <opus/opus.h>

#include <chrono>
#include <cstring>
#include <random>

namespace node {

static int64_t NowMs()
{
	return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
}

// --- json-c helpers ---------------------------------------------------------------------------

namespace {

struct Json
{
	json_object *o;
	explicit Json(json_object *o) : o(o) {}
	~Json() { if(o) json_object_put(o); }
	Json(const Json &) = delete;
	Json &operator=(const Json &) = delete;
	static Json Parse(const std::string &s) { return Json(json_tokener_parse(s.c_str())); }
	static Json Object() { return Json(json_object_new_object()); }
	explicit operator bool() const { return o && json_object_is_type(o, json_type_object); }

	json_object *Get(const char *key) const
	{
		json_object *v = nullptr;
		return o && json_object_object_get_ex(o, key, &v) ? v : nullptr;
	}
	std::string Str(const char *key, const std::string &def = {}) const
	{
		json_object *v = Get(key);
		return v && json_object_is_type(v, json_type_string) ? json_object_get_string(v) : def;
	}
	double Num(const char *key, double def = 0) const
	{
		json_object *v = Get(key);
		return v && (json_object_is_type(v, json_type_int) || json_object_is_type(v, json_type_double)) ? json_object_get_double(v) : def;
	}
	bool Bool(const char *key, bool def = false) const
	{
		json_object *v = Get(key);
		return v && json_object_is_type(v, json_type_boolean) ? json_object_get_boolean(v) : def;
	}
	void Set(const char *key, const std::string &v) { json_object_object_add(o, key, json_object_new_string(v.c_str())); }
	void Set(const char *key, bool v) { json_object_object_add(o, key, json_object_new_boolean(v)); }
	std::string Dump() const { return json_object_to_json_string_ext(o, JSON_C_TO_STRING_PLAIN); }
};

std::string Message(const char *type, std::initializer_list<std::pair<const char *, std::string>> fields = {})
{
	Json j = Json::Object();
	j.Set("type", std::string(type));
	for(auto &f : fields)
		j.Set(f.first, f.second);
	return j.Dump();
}

// One request/reply on a fresh WebSocket (hosts.list, hosts.wake).
bool Request(const std::string &node_address, const std::string &request, const std::string &reply_type,
	std::string *reply, std::string *error, int timeout_ms)
{
	std::string url = SignalUrl(node_address);
	if(url.empty())
	{
		if(error)
			*error = "Dirección del nodo inválida.";
		return false;
	}
	struct State
	{
		std::mutex m;
		std::condition_variable cv;
		bool done = false, ok = false;
		std::string reply, error;
	};
	auto st = std::make_shared<State>();
	auto finish = [st](bool ok, const std::string &text) {
		std::lock_guard<std::mutex> l(st->m);
		if(st->done)
			return;
		st->done = true;
		st->ok = ok;
		(ok ? st->reply : st->error) = text;
		st->cv.notify_all();
	};
	rtc::WebSocket::Configuration cfg;
	cfg.connectionTimeout = std::chrono::milliseconds(timeout_ms);
	auto ws = std::make_shared<rtc::WebSocket>(cfg);
	std::weak_ptr<rtc::WebSocket> weak = ws;
	ws->onOpen([weak, request]() {
		if(auto w = weak.lock())
			w->send(request);
	});
	ws->onMessage([](rtc::binary) {}, [finish, reply_type](rtc::string s) {
		Json j = Json::Parse(s);
		if(!j || j.Str("id") != "1")
			return;
		if(j.Str("type") == "error")
			finish(false, j.Str("message", "El nodo rechazó la petición."));
		else if(j.Str("type") == reply_type)
			finish(true, s);
	});
	ws->onError([finish](std::string e) { finish(false, "No se pudo conectar con el nodo: " + e); });
	ws->onClosed([finish]() { finish(false, "El nodo cerró la conexión."); });
	try
	{
		ws->open(url);
	}
	catch(const std::exception &e)
	{
		finish(false, std::string("No se pudo conectar con el nodo: ") + e.what());
	}
	std::unique_lock<std::mutex> l(st->m);
	st->cv.wait_for(l, std::chrono::milliseconds(timeout_ms + 500), [&] { return st->done; });
	bool ok = st->done && st->ok;
	if(!st->done)
		st->error = "El nodo no respondió a tiempo.";
	if(reply)
		*reply = st->reply;
	if(error && !ok)
		*error = st->error;
	l.unlock();
	ws->close();
	return ok;
}

} // namespace

bool ListHosts(const std::string &node_address, std::vector<NodeHost> *hosts, std::string *error, int timeout_ms)
{
	Json req = Json::Object();
	req.Set("type", std::string("hosts.list"));
	req.Set("id", std::string("1"));
	std::string reply;
	if(!Request(node_address, req.Dump(), "hosts.updated", &reply, error, timeout_ms))
		return false;
	Json j = Json::Parse(reply);
	json_object *arr = j.Get("hosts");
	if(!arr || !json_object_is_type(arr, json_type_array))
	{
		if(error)
			*error = "Respuesta del nodo inesperada.";
		return false;
	}
	if(hosts)
	{
		hosts->clear();
		for(size_t i = 0; i < json_object_array_length(arr); i++)
		{
			json_object *h = json_object_array_get_idx(arr, i);
			Json view(json_object_get(h)); // own a reference for the helper
			NodeHost n;
			n.id = view.Str("id");
			n.nickname = view.Str("nickname");
			n.address = view.Str("address");
			n.state = view.Str("state", "unknown");
			n.registered = view.Bool("registered");
			n.ps5 = view.Str("target", "ps5") == "ps5";
			if(!n.id.empty())
				hosts->push_back(n);
		}
	}
	return true;
}

bool WakeHost(const std::string &node_address, const std::string &host_id, std::string *error, int timeout_ms)
{
	Json req = Json::Object();
	req.Set("type", std::string("hosts.wake"));
	req.Set("id", std::string("1"));
	req.Set("hostId", host_id);
	return Request(node_address, req.Dump(), "hosts.wake_sent", nullptr, error, timeout_ms);
}

// --- Peer -------------------------------------------------------------------------------------

/** Receives the video track's RTP for the assembler and keeps its send path for RTCP. */
class VideoHandler : public rtc::MediaHandler
{
public:
	std::function<void(const uint8_t *, size_t)> on_rtp;
	std::mutex send_mutex;
	rtc::message_callback send;

	void incoming(rtc::message_vector &messages, const rtc::message_callback &s) override
	{
		{
			std::lock_guard<std::mutex> l(send_mutex);
			if(!send)
				send = s;
		}
		for(auto &m : messages)
		{
			if(m->type == rtc::Message::Binary && on_rtp)
				on_rtp(reinterpret_cast<const uint8_t *>(m->data()), m->size());
		}
		messages.clear();
	}

	void SendRtcp(const std::vector<uint8_t> &p)
	{
		rtc::message_callback s;
		{
			std::lock_guard<std::mutex> l(send_mutex);
			s = send;
		}
		if(!s)
			return;
		auto bytes = reinterpret_cast<const rtc::byte *>(p.data());
		s(rtc::make_message(bytes, bytes + p.size(), rtc::Message::Control));
	}
};

struct Peer
{
	std::shared_ptr<rtc::WebSocket> ws;
	std::shared_ptr<rtc::PeerConnection> pc;
	std::shared_ptr<rtc::Track> video;
	std::vector<std::shared_ptr<rtc::Track>> other_tracks;
	std::shared_ptr<VideoHandler> video_handler;
	std::shared_ptr<rtc::DataChannel> input, control, audio;
	uint32_t own_ssrc = 0;
	std::atomic<uint32_t> media_ssrc{0};
};

NodeTransport::NodeTransport(ChiakiLog *log, const std::string &node_address, const std::string &host_id, const Sinks &sinks)
	: log(log), url(SignalUrl(node_address)), host_id(host_id), sinks(sinks)
{
	chiaki_controller_state_set_idle(&controller);
	H264Assembler::Callbacks cb;
	cb.on_frame = [this](std::vector<uint8_t> &&frame, int32_t lost) {
		if(!this->sinks.video_cb)
			return;
		size_t size = frame.size();
		frame.resize(size + CHIAKI_VIDEO_BUFFER_PADDING_SIZE, 0); // chiaki's decoders read past the end
		this->sinks.video_cb(frame.data(), size, lost, false, this->sinks.video_cb_user);
		Connected();
	};
	cb.on_nack = [this](const std::vector<uint16_t> &seqs) {
		std::shared_ptr<Peer> p;
		{
			std::lock_guard<std::mutex> l(mutex);
			p = peer;
		}
		if(p && p->media_ssrc)
			SendRtcp(BuildNack(p->own_ssrc, p->media_ssrc, seqs));
	};
	cb.on_keyframe_request = [this]() { RequestIdr(); };
	assembler_callbacks = cb;
	assembler = std::make_unique<H264Assembler>(std::move(cb));
}

NodeTransport::~NodeTransport()
{
	quit_sent = true; // no events into a session that is going away
	running = false;
	worker_cv.notify_all();
	if(worker.joinable())
		worker.join();
	std::shared_ptr<Peer> p;
	{
		std::lock_guard<std::mutex> l(mutex);
		p = std::move(peer);
	}
	if(p)
	{
		if(p->pc)
			p->pc->close();
		if(p->ws)
			p->ws->close();
	}
}

bool NodeTransport::Start(std::string *error)
{
	if(url.empty())
	{
		if(error)
			*error = "Dirección del nodo inválida.";
		return false;
	}
	if(running.exchange(true))
		return true;
	// A retry after a failed attempt (StreamSession retries for a few seconds): start clean.
	if(worker.joinable())
		worker.join();
	{
		std::shared_ptr<Peer> old;
		{
			std::lock_guard<std::mutex> l(mutex);
			old = std::move(peer);
			stop_deadline_ms = 0;
			controller_dirty = true;
		}
		if(old)
		{
			if(old->pc)
				old->pc->close();
			if(old->ws)
				old->ws->close();
		}
		std::lock_guard<std::mutex> vl(video_mutex);
		H264Assembler::Callbacks cb = assembler_callbacks;
		assembler = std::make_unique<H264Assembler>(std::move(cb));
	}
	audio_header_sent = false;
	last_audio_seq.reset();
	last_haptics_seq.reset();
	quit_sent = false;
	connected_sent = false;
	stopping = false;
	auto p = std::make_shared<Peer>();
	std::random_device rd;
	p->own_ssrc = (uint32_t(rd()) << 1) | 1;
	rtc::WebSocket::Configuration cfg;
	cfg.connectionTimeout = std::chrono::milliseconds(8000);
	cfg.pingInterval = std::chrono::milliseconds(5000);
	p->ws = std::make_shared<rtc::WebSocket>(cfg);
	p->ws->onOpen([this]() {
		CHIAKI_LOGI(log, "Node: connected to %s, starting the session", url.c_str());
		Json j = Json::Object();
		j.Set("type", std::string("session.start"));
		j.Set("id", std::string("start"));
		j.Set("hostId", host_id);
		// The Deck reaches the bridge through Tailscale (FS-16): only its Tailscale candidates.
		j.Set("connection", std::string("tailscale"));
		Send(j.Dump());
	});
	p->ws->onMessage([](rtc::binary) {}, [this](rtc::string s) { OnSignal(s); });
	p->ws->onError([this](std::string e) {
		CHIAKI_LOGE(log, "Node: signaling error: %s", e.c_str());
		Quit(CHIAKI_QUIT_REASON_CTRL_CONNECT_FAILED, "No se pudo conectar con el nodo de casa: " + e);
	});
	p->ws->onClosed([this]() {
		if(stopping)
			Quit(CHIAKI_QUIT_REASON_STOPPED, {});
		else
			Quit(CHIAKI_QUIT_REASON_STREAM_CONNECTION_REMOTE_DISCONNECTED, "Se cortó la conexión con el nodo de casa.");
	});
	{
		std::lock_guard<std::mutex> l(mutex);
		peer = p;
	}
	worker = std::thread([this]() { WorkerMain(); });
	try
	{
		p->ws->open(url);
	}
	catch(const std::exception &e)
	{
		if(error)
			*error = std::string("No se pudo conectar con el nodo: ") + e.what();
		running = false;
		worker_cv.notify_all();
		worker.join();
		return false;
	}
	return true;
}

void NodeTransport::Stop(bool sleep)
{
	if(!running)
		return;
	stopping = true;
	Json j = Json::Object();
	j.Set("type", std::string("session.stop"));
	j.Set("sleep", sleep);
	Send(j.Dump());
	// The node answers with session.ended; if it does not within 3 s, quit anyway.
	std::lock_guard<std::mutex> l(mutex);
	stop_deadline_ms = NowMs() + 3000;
}

void NodeTransport::Send(const std::string &json)
{
	std::shared_ptr<Peer> p;
	{
		std::lock_guard<std::mutex> l(mutex);
		p = peer;
	}
	if(!p || !p->ws || !p->ws->isOpen())
		return;
	try
	{
		p->ws->send(json);
	}
	catch(const std::exception &e)
	{
		CHIAKI_LOGW(log, "Node: send failed: %s", e.what());
	}
}

void NodeTransport::OnSignal(const std::string &text)
{
	Json j = Json::Parse(text);
	if(!j)
		return;
	std::string type = j.Str("type");
	if(type == "sdp.offer")
		OnOffer(j.Str("sdp"));
	else if(type == "ice.candidate")
	{
		std::shared_ptr<Peer> p;
		{
			std::lock_guard<std::mutex> l(mutex);
			p = peer;
		}
		std::string cand = j.Str("candidate");
		if(p && p->pc && !cand.empty())
		{
			try
			{
				p->pc->addRemoteCandidate(rtc::Candidate(cand, j.Str("mid")));
			}
			catch(const std::exception &e)
			{
				CHIAKI_LOGW(log, "Node: bad candidate: %s", e.what());
			}
		}
	}
	else if(type == "session.started")
		CHIAKI_LOGI(log, "Node: session started on the node");
	else if(type == "session.state")
	{
		CHIAKI_LOGI(log, "Node: session %s", j.Str("state").c_str());
		if(j.Str("state") == "streaming")
			Connected();
	}
	else if(type == "session.pin_request")
	{
		ChiakiEvent e = {};
		e.type = CHIAKI_EVENT_LOGIN_PIN_REQUEST;
		e.login_pin_request.pin_incorrect = j.Bool("incorrect");
		Event(e);
	}
	else if(type == "session.ended")
	{
		std::string reason = j.Str("reason");
		std::string text = j.Str("reasonText");
		CHIAKI_LOGI(log, "Node: session ended (%s) %s", reason.c_str(), text.c_str());
		ChiakiQuitReason r = CHIAKI_QUIT_REASON_STREAM_CONNECTION_UNKNOWN;
		if(reason == "stopped" || stopping)
			r = CHIAKI_QUIT_REASON_STOPPED;
		else if(!reason.empty() && reason.find_first_not_of("0123456789") == std::string::npos)
		{
			int n = std::stoi(reason);
			if(n >= CHIAKI_QUIT_REASON_NONE && n <= CHIAKI_QUIT_REASON_PSN_REGIST_FAILED)
				r = static_cast<ChiakiQuitReason>(n);
		}
		Quit(r, text);
	}
	else if(type == "error")
	{
		std::string msg = j.Str("message", "El nodo rechazó la sesión.");
		CHIAKI_LOGE(log, "Node: %s (%s)", msg.c_str(), j.Str("code").c_str());
		if(j.Str("id") == "start")
		{
			ChiakiQuitReason r = j.Str("code") == "session_active" ? CHIAKI_QUIT_REASON_SESSION_REQUEST_RP_IN_USE : CHIAKI_QUIT_REASON_SESSION_REQUEST_UNKNOWN;
			Quit(r, msg);
		}
	}
}

void NodeTransport::OnOffer(const std::string &sdp)
{
	std::shared_ptr<Peer> p;
	{
		std::lock_guard<std::mutex> l(mutex);
		p = peer;
	}
	if(!p)
		return;
	if(p->pc)
		p->pc->close();
	rtc::Configuration cfg; // no STUN/TURN: the bridge offers host candidates (TS-03)
	cfg.disableAutoGathering = false;
	auto pc = std::make_shared<rtc::PeerConnection>(cfg);
	p->pc = pc;
	std::weak_ptr<Peer> wp = p;
	pc->onLocalDescription([this](rtc::Description d) {
		Json j = Json::Object();
		j.Set("type", std::string("sdp.answer"));
		j.Set("sdp", std::string(d));
		Send(j.Dump());
	});
	pc->onLocalCandidate([this](rtc::Candidate c) {
		Json j = Json::Object();
		j.Set("type", std::string("ice.candidate"));
		j.Set("candidate", std::string(c));
		j.Set("mid", c.mid());
		Send(j.Dump());
	});
	pc->onStateChange([this](rtc::PeerConnection::State s) {
		if(s == rtc::PeerConnection::State::Connected)
			CHIAKI_LOGI(log, "Node: WebRTC connected");
		else if(s == rtc::PeerConnection::State::Failed)
			Quit(CHIAKI_QUIT_REASON_STREAM_CONNECTION_UNKNOWN, "No se pudo abrir el video con el nodo (WebRTC). ¿Está Tailscale activo en este equipo?");
		else if(s == rtc::PeerConnection::State::Disconnected && !stopping)
			CHIAKI_LOGW(log, "Node: WebRTC disconnected");
	});
	pc->onTrack([this, wp](std::shared_ptr<rtc::Track> track) {
		auto p = wp.lock();
		if(!p)
			return;
		if(track->description().type() == "video")
		{
			auto h = std::make_shared<VideoHandler>();
			h->on_rtp = [this](const uint8_t *d, size_t n) { OnRtp(d, n); };
			track->setMediaHandler(h);
			p->video = track;
			p->video_handler = h;
		}
		else
			p->other_tracks.push_back(track); // audio goes over the `audio` channel; the mic is unused
	});
	pc->onDataChannel([this, wp](std::shared_ptr<rtc::DataChannel> dc) {
		auto p = wp.lock();
		if(!p)
			return;
		std::string label = dc->label();
		if(label == "input")
			p->input = dc;
		else if(label == "control")
		{
			p->control = dc;
			dc->onMessage([](rtc::binary) {}, [this](rtc::string s) { OnControl(s); });
		}
		else if(label == "audio")
		{
			p->audio = dc;
			std::weak_ptr<rtc::DataChannel> wdc = dc;
			auto opt_in = [wdc]() {
				if(auto d = wdc.lock())
				{
					rtc::binary b{static_cast<rtc::byte>(kNativeOptIn)};
					d->send(b);
				}
			};
			dc->onOpen(opt_in);
			dc->onMessage([this](rtc::binary b) { OnAudioChannel(reinterpret_cast<const uint8_t *>(b.data()), b.size()); }, [](rtc::string) {});
			if(dc->isOpen())
				opt_in();
		}
	});
	try
	{
		pc->setRemoteDescription(rtc::Description(sdp, "offer"));
	}
	catch(const std::exception &e)
	{
		CHIAKI_LOGE(log, "Node: bad offer: %s", e.what());
		Quit(CHIAKI_QUIT_REASON_STREAM_CONNECTION_UNKNOWN, "El nodo mandó una oferta de video que no se entiende.");
	}
}

void NodeTransport::OnRtp(const uint8_t *data, size_t size)
{
	auto pkt = ParseRtp(data, size);
	if(!pkt)
		return;
	{
		std::lock_guard<std::mutex> l(mutex);
		if(peer)
			peer->media_ssrc = pkt->ssrc;
	}
	std::lock_guard<std::mutex> l(video_mutex);
	assembler->Push(*pkt, NowMs());
}

void NodeTransport::SendRtcp(const std::vector<uint8_t> &packet)
{
	std::shared_ptr<Peer> p;
	{
		std::lock_guard<std::mutex> l(mutex);
		p = peer;
	}
	if(p && p->video_handler)
		p->video_handler->SendRtcp(packet);
}

void NodeTransport::RequestIdr()
{
	// PLI on the video track (the bridge asks the console for an IDR) and the same over `control`.
	std::shared_ptr<Peer> p;
	{
		std::lock_guard<std::mutex> l(mutex);
		p = peer;
	}
	if(!p)
		return;
	if(p->media_ssrc)
		SendRtcp(BuildPli(p->own_ssrc, p->media_ssrc));
	if(p->control && p->control->isOpen())
	{
		try
		{
			p->control->send(Message("idr"));
		}
		catch(const std::exception &)
		{
		}
	}
}

void NodeTransport::OnAudioChannel(const uint8_t *data, size_t size)
{
	auto f = ParseAudioFrame(data, size);
	if(!f || f->size == 0)
		return;
	if(f->version == kAudioOpus)
	{
		// Unordered channel: a packet older than the last one played is late, drop it.
		if(last_audio_seq && !SeqNewer(f->seq, *last_audio_seq))
			return;
		last_audio_seq = f->seq;
		int frames = opus_packet_get_nb_samples(f->data, static_cast<opus_int32>(f->size), 48000);
		if(frames > 0 && (!audio_header_sent || static_cast<uint32_t>(frames) != audio_frame_size))
		{
			// Same header the console sends (2 ch, 16 bit, 48 kHz): chiaki's Opus sink sets up with it.
			ChiakiAudioHeader h;
			chiaki_audio_header_set(&h, 2, 16, 48000, static_cast<uint32_t>(frames));
			audio_frame_size = static_cast<uint32_t>(frames);
			audio_header_sent = true;
			if(sinks.audio.header_cb)
				sinks.audio.header_cb(&h, sinks.audio.user);
		}
		if(audio_header_sent && sinks.audio.frame_cb)
			sinks.audio.frame_cb(const_cast<uint8_t *>(f->data), f->size, sinks.audio.user);
	}
	else if(f->version == kAudioHaptics)
	{
		if(last_haptics_seq && !SeqNewer(f->seq, *last_haptics_seq))
			return;
		last_haptics_seq = f->seq;
		if(sinks.haptics.frame_cb)
			sinks.haptics.frame_cb(const_cast<uint8_t *>(f->data), f->size, sinks.haptics.user);
	}
}

void NodeTransport::OnControl(const std::string &text)
{
	Json j = Json::Parse(text);
	if(!j)
		return;
	std::string type = j.Str("type");
	if(type == "stats")
	{
		std::lock_guard<std::mutex> l(mutex);
		stats.bitrate_kbps = j.Num("bitrateKbps");
		stats.fps = j.Num("fps");
		stats.rtt_ms = j.Num("rttMs", -1);
		stats.session_bytes = static_cast<uint64_t>(j.Num("sessionBytes"));
		stats.frames_lost = static_cast<int>(j.Num("framesLost"));
		stats.ts_path = j.Str("tsPath");
		stats.connection = j.Str("connection");
		stats.latency_mode = j.Str("latencyMode");
		return;
	}
	ChiakiEvent e = {};
	if(type == "rumble")
	{
		e.type = CHIAKI_EVENT_RUMBLE;
		e.rumble.left = static_cast<uint8_t>(j.Num("left"));
		e.rumble.right = static_cast<uint8_t>(j.Num("right"));
		Event(e);
		return;
	}
	if(type != "event")
		return; // keyboard.*: chiaki-ng's GUI does not use the console keyboard
	std::string ev = j.Str("event");
	auto bytes = [&j](const char *key, uint8_t *out, size_t n) {
		json_object *a = j.Get(key);
		if(!a || !json_object_is_type(a, json_type_array))
			return;
		for(size_t i = 0; i < n && i < json_object_array_length(a); i++)
			out[i] = static_cast<uint8_t>(json_object_get_int(json_object_array_get_idx(a, i)));
	};
	if(ev == "trigger_effects")
	{
		e.type = CHIAKI_EVENT_TRIGGER_EFFECTS;
		e.trigger_effects.type_left = static_cast<uint8_t>(j.Num("typeLeft"));
		e.trigger_effects.type_right = static_cast<uint8_t>(j.Num("typeRight"));
		bytes("left", e.trigger_effects.left, 10);
		bytes("right", e.trigger_effects.right, 10);
	}
	else if(ev == "led")
	{
		e.type = CHIAKI_EVENT_LED_COLOR;
		bytes("rgb", e.led_state, 3);
	}
	else if(ev == "player_index")
	{
		e.type = CHIAKI_EVENT_PLAYER_INDEX;
		e.player_index = static_cast<uint8_t>(j.Num("index"));
	}
	else if(ev == "haptic_intensity" || ev == "trigger_intensity")
	{
		e.type = ev == "haptic_intensity" ? CHIAKI_EVENT_HAPTIC_INTENSITY : CHIAKI_EVENT_TRIGGER_INTENSITY;
		e.intensity = static_cast<ChiakiDualSenseEffectIntensity>(static_cast<int>(j.Num("intensity")));
	}
	else if(ev == "motion_reset")
		e.type = CHIAKI_EVENT_MOTION_RESET;
	else
		return;
	Event(e);
}

void NodeTransport::Event(ChiakiEvent &event)
{
	if(sinks.event_cb)
		sinks.event_cb(&event, sinks.event_cb_user);
}

void NodeTransport::Connected()
{
	if(connected_sent.exchange(true))
		return;
	ChiakiEvent e = {};
	e.type = CHIAKI_EVENT_CONNECTED;
	Event(e);
}

void NodeTransport::Quit(ChiakiQuitReason reason, const std::string &text)
{
	if(quit_sent.exchange(true))
		return;
	running = false;
	worker_cv.notify_all();
	quit_text = text;
	ChiakiEvent e = {};
	e.type = CHIAKI_EVENT_QUIT;
	e.quit.reason = reason;
	e.quit.reason_str = quit_text.empty() ? nullptr : quit_text.c_str();
	Event(e);
}

void NodeTransport::SetControllerState(const ChiakiControllerState &state)
{
	std::lock_guard<std::mutex> l(mutex);
	ChiakiControllerState s = state;
	if(!chiaki_controller_state_equals(&controller, &s))
	{
		controller = state;
		controller_dirty = true;
	}
	worker_cv.notify_all();
}

void NodeTransport::SendInput(int64_t now_ms)
{
	std::shared_ptr<rtc::DataChannel> dc;
	uint8_t buf[kInputV2Size];
	{
		std::lock_guard<std::mutex> l(mutex);
		if(!peer || !peer->input || !peer->input->isOpen())
			return;
		if(!controller_dirty && now_ms - last_input_ms < 50)
			return;
		EncodeInputV2(input_seq++, controller, buf);
		controller_dirty = false;
		last_input_ms = now_ms;
		dc = peer->input;
	}
	try
	{
		dc->send(reinterpret_cast<const rtc::byte *>(buf), sizeof(buf));
	}
	catch(const std::exception &)
	{
	}
}

void NodeTransport::WorkerMain()
{
	std::unique_lock<std::mutex> l(mutex);
	while(running)
	{
		worker_cv.wait_for(l, std::chrono::milliseconds(10));
		if(!running)
			break;
		int64_t now = NowMs();
		bool stop_timeout = stop_deadline_ms && now > stop_deadline_ms;
		l.unlock();
		SendInput(now);
		{
			std::lock_guard<std::mutex> vl(video_mutex);
			assembler->Poll(now);
		}
		if(stop_timeout)
			Quit(CHIAKI_QUIT_REASON_STOPPED, {});
		l.lock();
	}
}

void NodeTransport::SetLoginPin(const std::string &pin)
{
	Json j = Json::Object();
	j.Set("type", std::string("session.pin"));
	j.Set("pin", pin);
	Send(j.Dump());
}

static void SendControl(const std::shared_ptr<Peer> &p, const std::string &msg)
{
	if(p && p->control && p->control->isOpen())
	{
		try
		{
			p->control->send(msg);
		}
		catch(const std::exception &)
		{
		}
	}
}

void NodeTransport::GoHome()
{
	std::lock_guard<std::mutex> l(mutex);
	SendControl(peer, Message("home"));
}

void NodeTransport::KeyboardSetText(const std::string &text)
{
	std::lock_guard<std::mutex> l(mutex);
	SendControl(peer, Message("keyboard.set_text", {{"text", text}}));
}

void NodeTransport::KeyboardAccept()
{
	std::lock_guard<std::mutex> l(mutex);
	SendControl(peer, Message("keyboard.accept"));
}

void NodeTransport::KeyboardReject()
{
	std::lock_guard<std::mutex> l(mutex);
	SendControl(peer, Message("keyboard.reject"));
}

double NodeTransport::BitrateKbps()
{
	std::lock_guard<std::mutex> l(mutex);
	return stats.bitrate_kbps;
}

NodeStats NodeTransport::Stats()
{
	NodeStats s;
	{
		std::lock_guard<std::mutex> l(mutex);
		s = stats;
	}
	std::lock_guard<std::mutex> l(video_mutex);
	s.frames_dropped_here = assembler->FramesDropped();
	s.nacks = assembler->Nacks();
	return s;
}

} // namespace node
