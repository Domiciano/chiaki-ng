// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#pragma once

#include <chiaki/discoveryservice.h>
#include <chiaki/log.h>

#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

namespace bridge {

struct DiscoveredHost
{
	std::string id; // host-id from discovery, lowercase hex (= server MAC)
	std::string nickname;
	std::string address;
	std::string state; // "ready" | "standby" | "unknown"
	bool ps5 = true;
	std::string running_app;

	bool operator==(const DiscoveredHost &o) const
	{
		return id == o.id && nickname == o.nickname && address == o.address && state == o.state
			&& ps5 == o.ps5 && running_app == o.running_app;
	}
};

// Broadcast discovery plus one unicast probe per manual address (FS-02 R4): in the
// reference deployment the PS5 sits behind another router and broadcast never arrives.
class DiscoveryService
{
public:
	using Callback = std::function<void(const std::vector<DiscoveredHost> &)>;

	DiscoveryService(ChiakiLog *log, Callback cb);
	~DiscoveryService();

	bool Start(bool broadcast, const std::vector<std::string> &manual_addresses);
	void Stop();
	bool AddAddress(const std::string &address);
	void RemoveAddress(const std::string &address);

	std::vector<DiscoveredHost> Hosts() const;

	// Unicast wakeup (FS-02 R5).
	bool Wake(const std::string &address, uint64_t credential, bool ps5);

private:
	struct Probe;
	ChiakiLog *log;
	Callback cb;
	mutable std::mutex mutex;
	std::map<std::string, std::unique_ptr<Probe>> probes; // key: "*" for broadcast, else address
	std::vector<DiscoveredHost> last_merged;

	bool StartProbe(const std::string &key);
	void OnProbeHosts(Probe *probe, ChiakiDiscoveryHost *hosts, size_t count);
	std::vector<DiscoveredHost> MergeLocked() const;
	static void ProbeCb(ChiakiDiscoveryHost *hosts, size_t count, void *user);
};

} // namespace bridge
