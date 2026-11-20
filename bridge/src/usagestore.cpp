// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#include "usagestore.hpp"
#include "util.hpp"

#include <ctime>
#include <fstream>

namespace bridge {

bool IsNetwork(const std::string &n) { return n == "wifi" || n == "mobile"; }

static nlohmann::json SessionToJson(const SessionRecord &s)
{
	return {{"id", s.id}, {"startedAt", s.started}, {"month", s.month}, {"seconds", s.seconds}, {"bytes", s.bytes},
		{"network", IsNetwork(s.network) ? nlohmann::json(s.network) : nlohmann::json(nullptr)}};
}

nlohmann::json UsageToJson(const HostUsage &u, const std::string &current_month)
{
	auto totals = [](const std::vector<const SessionRecord *> &list) {
		uint64_t bytes = 0, wifi = 0, mobile = 0, unknown = 0;
		for(const auto *s : list)
		{
			bytes += s->bytes;
			(s->network == "wifi" ? wifi : s->network == "mobile" ? mobile : unknown) += s->bytes;
		}
		return nlohmann::json{{"bytes", bytes}, {"wifi", wifi}, {"mobile", mobile}, {"unknown", unknown}, {"sessions", list.size()}};
	};
	std::vector<const SessionRecord *> all, month;
	for(const auto &s : u.sessions)
	{
		all.push_back(&s);
		if(s.month == current_month)
			month.push_back(&s);
	}
	nlohmann::json history = nlohmann::json::array();
	for(size_t i = 0; i < u.sessions.size() && i < kHistoryInReply; i++)
		history.push_back(SessionToJson(u.sessions[u.sessions.size() - 1 - i]));
	return {{"since", u.since}, {"month", current_month}, {"total", totals(all)}, {"thisMonth", totals(month)}, {"history", history}};
}

UsageStore::UsageStore(std::string path) : path(std::move(path)) {}

std::string UsageStore::IsoUtc(std::chrono::system_clock::time_point t)
{
	std::time_t tt = std::chrono::system_clock::to_time_t(t);
	std::tm tm = *std::gmtime(&tt); // worker thread only
	char buf[32];
	std::strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%SZ", &tm);
	return buf;
}

std::string UsageStore::LocalMonth(std::chrono::system_clock::time_point t)
{
	std::time_t tt = std::chrono::system_clock::to_time_t(t);
	std::tm tm = *std::localtime(&tt);
	char buf[16];
	std::strftime(buf, sizeof(buf), "%Y-%m", &tm);
	return buf;
}

bool UsageStore::Load()
{
	std::lock_guard<std::mutex> lock(mutex);
	std::ifstream f(path);
	if(!f)
		return true;
	nlohmann::json j = nlohmann::json::parse(f, nullptr, false);
	if(j.is_discarded() || !j.is_object())
		return false;
	std::map<std::string, HostUsage> h;
	for(const auto &[id, u] : j.items())
	{
		if(!u.is_object())
			continue;
		HostUsage hu;
		hu.since = u.value("since", std::string());
		if(u.contains("sessions") && u["sessions"].is_array())
		{
			for(const auto &sj : u["sessions"])
			{
				if(!sj.is_object())
					continue;
				SessionRecord s;
				s.id = sj.value("id", int64_t(0));
				s.started = sj.value("startedAt", std::string());
				s.month = sj.value("month", std::string());
				s.seconds = sj.value("seconds", uint64_t(0));
				s.bytes = sj.value("bytes", uint64_t(0));
				if(sj.contains("network") && sj["network"].is_string())
					s.network = sj["network"].get<std::string>();
				hu.sessions.push_back(s);
			}
		}
		h[id] = hu;
	}
	hosts = std::move(h);
	return true;
}

HostUsage UsageStore::Get(const std::string &host_id) const
{
	std::lock_guard<std::mutex> lock(mutex);
	auto it = hosts.find(host_id);
	return it != hosts.end() ? it->second : HostUsage{};
}

int64_t UsageStore::Record(const std::string &host_id, uint64_t bytes, std::chrono::system_clock::time_point started,
	std::chrono::system_clock::time_point ended)
{
	using namespace std::chrono;
	std::lock_guard<std::mutex> lock(mutex);
	HostUsage &u = hosts[host_id];
	if(u.since.empty())
		u.since = IsoUtc(started);
	SessionRecord s;
	s.id = duration_cast<milliseconds>(started.time_since_epoch()).count();
	if(!u.sessions.empty() && s.id <= u.sessions.back().id)
		s.id = u.sessions.back().id + 1;
	s.started = IsoUtc(started);
	s.month = LocalMonth(started);
	s.seconds = static_cast<uint64_t>(duration_cast<seconds>(ended - started).count());
	s.bytes = bytes;
	u.sessions.push_back(s);
	if(u.sessions.size() > kMaxSessionsPerHost)
		u.sessions.erase(u.sessions.begin(), u.sessions.begin() + static_cast<long>(u.sessions.size() - kMaxSessionsPerHost));
	Save();
	return s.id;
}

bool UsageStore::Tag(const std::string &host_id, int64_t session_id, const std::string &network)
{
	std::lock_guard<std::mutex> lock(mutex);
	auto it = hosts.find(host_id);
	if(it == hosts.end() || !IsNetwork(network))
		return false;
	for(auto &s : it->second.sessions)
	{
		if(s.id == session_id)
		{
			s.network = network;
			return Save();
		}
	}
	return false;
}

bool UsageStore::Reset(const std::string &host_id)
{
	std::lock_guard<std::mutex> lock(mutex);
	HostUsage fresh;
	fresh.since = IsoUtc(std::chrono::system_clock::now());
	hosts[host_id] = fresh;
	return Save();
}

bool UsageStore::Remove(const std::string &host_id)
{
	std::lock_guard<std::mutex> lock(mutex);
	if(!hosts.erase(host_id))
		return true;
	return Save();
}

bool UsageStore::Save()
{
	nlohmann::json j = nlohmann::json::object();
	for(const auto &[id, u] : hosts)
	{
		nlohmann::json sessions = nlohmann::json::array();
		for(const auto &s : u.sessions)
			sessions.push_back(SessionToJson(s));
		j[id] = {{"since", u.since}, {"sessions", sessions}};
	}
	return WriteFileAtomic(path, j.dump(2) + "\n", false);
}

} // namespace bridge
