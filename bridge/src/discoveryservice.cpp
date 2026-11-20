// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#include "discoveryservice.hpp"

#include <chiaki/discovery.h>

#include <algorithm>
#include <cctype>
#include <cstring>

#ifdef _WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
#else
#include <arpa/inet.h>
#include <netinet/in.h>
#endif

namespace bridge {

static constexpr uint64_t PING_MS = 1000;
static constexpr uint64_t DROP_PINGS = 4;
static constexpr size_t HOSTS_MAX = 16;

struct DiscoveryService::Probe
{
	DiscoveryService *owner = nullptr;
	std::string key;
	ChiakiDiscoveryService service = {};
	bool running = false;
	std::vector<DiscoveredHost> hosts;
};

DiscoveryService::DiscoveryService(ChiakiLog *log, Callback cb) : log(log), cb(std::move(cb)) {}

DiscoveryService::~DiscoveryService() { Stop(); }

bool DiscoveryService::Start(bool broadcast, const std::vector<std::string> &manual_addresses)
{
	bool ok = true;
	if(broadcast)
		ok &= StartProbe("*");
	for(const auto &a : manual_addresses)
		ok &= StartProbe(a);
	return ok;
}

bool DiscoveryService::StartProbe(const std::string &key)
{
	{
		std::lock_guard<std::mutex> lock(mutex);
		if(probes.count(key))
			return true;
	}
	auto probe = std::make_unique<Probe>();
	probe->owner = this;
	probe->key = key;

	struct sockaddr_in in_addr = {};
	in_addr.sin_family = AF_INET;
	in_addr.sin_addr.s_addr = 0xffffffff;
	struct sockaddr_storage addr = {};
	std::memcpy(&addr, &in_addr, sizeof(in_addr));

	ChiakiDiscoveryServiceOptions options = {};
	options.ping_ms = PING_MS;
	options.ping_initial_ms = 0;
	options.hosts_max = HOSTS_MAX;
	options.host_drop_pings = DROP_PINGS;
	options.send_addr = &addr;
	options.send_addr_size = sizeof(in_addr);
	std::string host = key;
	options.send_host = key == "*" ? nullptr : host.data();
	options.cb = ProbeCb;
	options.cb_user = probe.get();

	ChiakiErrorCode err = chiaki_discovery_service_init(&probe->service, &options, log);
	if(err != CHIAKI_ERR_SUCCESS)
	{
		CHIAKI_LOGE(log, "Discovery for %s failed: %s", key.c_str(), chiaki_error_string(err));
		return false;
	}
	probe->running = true;
	CHIAKI_LOGI(log, "Discovery started for %s", key == "*" ? "broadcast" : key.c_str());
	std::lock_guard<std::mutex> lock(mutex);
	probes[key] = std::move(probe);
	return true;
}

void DiscoveryService::Stop()
{
	std::map<std::string, std::unique_ptr<Probe>> old;
	{
		std::lock_guard<std::mutex> lock(mutex);
		old.swap(probes);
	}
	for(auto &kv : old)
		if(kv.second->running)
			chiaki_discovery_service_fini(&kv.second->service);
}

bool DiscoveryService::AddAddress(const std::string &address) { return StartProbe(address); }

void DiscoveryService::RemoveAddress(const std::string &address)
{
	std::unique_ptr<Probe> p;
	{
		std::lock_guard<std::mutex> lock(mutex);
		auto it = probes.find(address);
		if(it == probes.end())
			return;
		p = std::move(it->second);
		probes.erase(it);
	}
	if(p->running)
		chiaki_discovery_service_fini(&p->service);
}

void DiscoveryService::ProbeCb(ChiakiDiscoveryHost *hosts, size_t count, void *user)
{
	auto probe = static_cast<Probe *>(user);
	probe->owner->OnProbeHosts(probe, hosts, count);
}

static std::string Lower(std::string s)
{
	std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) { return char(std::tolower(c)); });
	return s;
}

void DiscoveryService::OnProbeHosts(Probe *probe, ChiakiDiscoveryHost *hosts, size_t count)
{
	std::vector<DiscoveredHost> list;
	for(size_t i = 0; i < count; i++)
	{
		const ChiakiDiscoveryHost &h = hosts[i];
		DiscoveredHost d;
		d.id = h.host_id ? Lower(h.host_id) : std::string();
		d.nickname = h.host_name ? h.host_name : "";
		d.address = h.host_addr ? h.host_addr : "";
		d.ps5 = chiaki_discovery_host_is_ps5(const_cast<ChiakiDiscoveryHost *>(&h));
		d.running_app = h.running_app_name ? h.running_app_name : "";
		switch(h.state)
		{
			case CHIAKI_DISCOVERY_HOST_STATE_READY: d.state = "ready"; break;
			case CHIAKI_DISCOVERY_HOST_STATE_STANDBY: d.state = "standby"; break;
			default: d.state = "unknown"; break;
		}
		if(d.ps5 && !d.id.empty()) // FS-02 R3: PS5 only in v0.1.0
			list.push_back(d);
	}

	std::vector<DiscoveredHost> merged;
	bool changed;
	{
		std::lock_guard<std::mutex> lock(mutex);
		probe->hosts = list;
		merged = MergeLocked();
		changed = merged != last_merged;
		if(changed)
			last_merged = merged;
	}
	if(changed && cb)
		cb(merged);
}

std::vector<DiscoveredHost> DiscoveryService::MergeLocked() const
{
	std::vector<DiscoveredHost> out;
	for(const auto &kv : probes)
	{
		for(const auto &h : kv.second->hosts)
		{
			auto it = std::find_if(out.begin(), out.end(), [&](const DiscoveredHost &o) { return o.id == h.id; });
			if(it == out.end())
				out.push_back(h);
		}
	}
	std::sort(out.begin(), out.end(), [](const DiscoveredHost &a, const DiscoveredHost &b) { return a.id < b.id; });
	return out;
}

std::vector<DiscoveredHost> DiscoveryService::Hosts() const
{
	std::lock_guard<std::mutex> lock(mutex);
	return last_merged;
}

bool DiscoveryService::Wake(const std::string &address, uint64_t credential, bool ps5)
{
	ChiakiErrorCode err = chiaki_discovery_wakeup(log, nullptr, address.c_str(), credential, ps5);
	if(err != CHIAKI_ERR_SUCCESS)
	{
		CHIAKI_LOGE(log, "Wakeup of %s failed: %s", address.c_str(), chiaki_error_string(err));
		return false;
	}
	CHIAKI_LOGI(log, "Wakeup sent to %s", address.c_str());
	return true;
}

} // namespace bridge
