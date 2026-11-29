// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#pragma once

#include "config.hpp"
#include "discoveryservice.hpp"
#include "hoststore.hpp"
#include "registservice.hpp"
#include "settingsstore.hpp"
#include "psnauth.hpp"
#include "connection.hpp"
#include "streamsession.hpp"
#include "usagestore.hpp"
#include "streamsession.hpp"
#include "tailscale.hpp"

#include <rtc/rtc.hpp>

#include <nlohmann/json.hpp>

#include <condition_variable>
#include <deque>
#include <functional>
#include <memory>
#include <mutex>
#include <set>
#include <string>
#include <thread>

namespace bridge {

// Builds the `hosts.updated` list: discovered consoles merged with registered ones.
nlohmann::json BuildHostList(const std::vector<DiscoveredHost> &discovered, const std::vector<RegisteredHost> &registered,
	const std::vector<std::string> &manual);

// WebSocket signaling (TS-03) and the bridge's state machine. All state changes run on
// a single worker thread; network/chiaki callbacks only post tasks to it.
class SignalServer
{
public:
	SignalServer(Config config, ChiakiLog *log);
	~SignalServer();

	bool Start();
	void Stop();

private:
	nlohmann::json WithConnectionModes(nlohmann::json list) const;
	using Ws = std::shared_ptr<rtc::WebSocket>;

	Config config;
	ChiakiLog *log;
	HostStore hosts;
	SettingsStore settings;
	UsageStore usage;
	Tailscale tailscale;
	DiscoveryService discovery;
	RegistService regist;
	std::unique_ptr<rtc::WebSocketServer> server;

	std::mutex clients_mutex;
	std::set<Ws> clients;

	// worker
	std::thread worker;
	std::mutex queue_mutex;
	std::condition_variable queue_cv;
	std::deque<std::function<void()>> queue;
	bool stopping = false;

	// session (worker thread only)
	std::unique_ptr<StreamSession> session;
	Ws session_owner;
	uint64_t session_generation = 0;
	std::string session_host_id;
	std::chrono::system_clock::time_point session_started_at;

	void Post(std::function<void()> task);
	void WorkerLoop();

	void OnClient(Ws ws);
	void OnMessage(const Ws &ws, const std::string &text);
	void Send(const Ws &ws, const nlohmann::json &j);
	void Broadcast(const nlohmann::json &j);
	void Reply(const Ws &ws, const nlohmann::json &req, nlohmann::json j);
	void Error(const Ws &ws, const nlohmann::json &req, const std::string &code, const std::string &message);
	void PushHosts();

	void StartSession(const Ws &ws, const nlohmann::json &req);
	void EndSession(uint64_t generation, const std::string &reason, const std::string &text, bool notify);
	void StopSession(bool sleep);
	std::string AddressFor(const RegisteredHost &h);
	PsnStore psn;
	bool psn_resolving = false;
	nlohmann::json PsnStatus() const;
	bool ListPsnDevices(const std::string &token, nlohmann::json &out, std::string *error);
	std::optional<std::string> PsnDuidFor(const std::string &token, const std::string &nickname, std::string *error);
	void LaunchSession(const Ws &ws, const nlohmann::json &req, const RegisteredHost &host, const std::string &address,
		const ConnectionPlan &plan, const StreamSettings &host_settings, const PsnConnect *psn_connect);
};

} // namespace bridge
