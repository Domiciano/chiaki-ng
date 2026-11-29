// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#include "hoststore.hpp"
#include "hex.hpp"
#include "util.hpp"

#include <algorithm>
#include <cstring>
#include <fstream>

namespace bridge {

std::optional<uint64_t> RegisteredHost::WakeCredential() const
{
	std::string s;
	for(uint8_t c : regist_key)
	{
		if(!c)
			break;
		s += static_cast<char>(c);
	}
	if(s.empty())
		return std::nullopt;
	char *end = nullptr;
	unsigned long long v = std::strtoull(s.c_str(), &end, 16);
	if(!end || *end)
		return std::nullopt;
	return static_cast<uint64_t>(v);
}

RegisteredHost RegisteredHost::FromChiaki(const ChiakiRegisteredHost &h, const std::string &address)
{
	RegisteredHost r;
	r.target = h.target;
	std::memcpy(r.server_mac.data(), h.server_mac, r.server_mac.size());
	r.id = HexEncode(r.server_mac.data(), r.server_mac.size());
	r.nickname = std::string(h.server_nickname, strnlen(h.server_nickname, sizeof(h.server_nickname)));
	std::memcpy(r.regist_key.data(), h.rp_regist_key, r.regist_key.size());
	std::memcpy(r.morning.data(), h.rp_key, r.morning.size());
	r.last_address = address;
	return r;
}

template<size_t N>
static bool DecodeHexInto(const nlohmann::json &j, const char *key, std::array<uint8_t, N> &out)
{
	if(!j.contains(key) || !j[key].is_string())
		return false;
	auto v = HexDecode(j[key].get<std::string>());
	if(!v || v->size() != N)
		return false;
	std::copy(v->begin(), v->end(), out.begin());
	return true;
}

nlohmann::json HostToJson(const RegisteredHost &h)
{
	nlohmann::json j = {
		{"id", h.id},
		{"nickname", h.nickname},
		{"target", static_cast<int>(h.target)},
		{"registKey", HexEncode(h.regist_key.data(), h.regist_key.size())},
		{"morning", HexEncode(h.morning.data(), h.morning.size())},
		{"serverMac", HexEncode(h.server_mac.data(), h.server_mac.size())},
		{"lastAddress", h.last_address},
	};
	if(h.psn_account_id)
		j["psnAccountId"] = Base64Encode(h.psn_account_id->data(), h.psn_account_id->size());
	return j;
}

std::optional<RegisteredHost> HostFromJson(const nlohmann::json &j)
{
	if(!j.is_object())
		return std::nullopt;
	RegisteredHost h;
	if(!DecodeHexInto(j, "registKey", h.regist_key) || !DecodeHexInto(j, "morning", h.morning)
		|| !DecodeHexInto(j, "serverMac", h.server_mac))
		return std::nullopt;
	h.id = HexEncode(h.server_mac.data(), h.server_mac.size());
	h.nickname = j.value("nickname", std::string());
	h.target = static_cast<ChiakiTarget>(j.value("target", static_cast<int>(CHIAKI_TARGET_PS5_1)));
	h.last_address = j.value("lastAddress", std::string());
	if(j.contains("psnAccountId") && j["psnAccountId"].is_string())
	{
		auto v = Base64Decode(j["psnAccountId"].get<std::string>());
		if(v && v->size() == CHIAKI_PSN_ACCOUNT_ID_SIZE)
		{
			std::array<uint8_t, CHIAKI_PSN_ACCOUNT_ID_SIZE> a{};
			std::copy(v->begin(), v->end(), a.begin());
			h.psn_account_id = a;
		}
	}
	return h;
}

HostStore::HostStore(std::string path) : path(std::move(path)) {}

bool HostStore::Load()
{
	std::lock_guard<std::mutex> lock(mutex);
	hosts.clear();
	manual.clear();
	std::ifstream f(path);
	if(!f)
		return true; // first run
	nlohmann::json j = nlohmann::json::parse(f, nullptr, false);
	if(j.is_discarded() || !j.is_object())
		return false;
	for(const auto &hj : j.value("hosts", nlohmann::json::array()))
		if(auto h = HostFromJson(hj))
			hosts.push_back(*h);
	for(const auto &a : j.value("manual", nlohmann::json::array()))
		if(a.is_string())
			manual.push_back(a.get<std::string>());
	return true;
}

bool HostStore::Save()
{
	std::lock_guard<std::mutex> lock(mutex);
	return SaveLocked();
}

bool HostStore::SaveLocked()
{
	nlohmann::json j = {{"hosts", nlohmann::json::array()}, {"manual", manual}};
	for(const auto &h : hosts)
		j["hosts"].push_back(HostToJson(h));
	// The regist key grants access to the console: owner-only file (TS-02).
	return WriteFileAtomic(path, j.dump(2) + "\n", true);
}

std::vector<RegisteredHost> HostStore::Hosts() const
{
	std::lock_guard<std::mutex> lock(mutex);
	return hosts;
}

std::optional<RegisteredHost> HostStore::Find(const std::string &id) const
{
	std::lock_guard<std::mutex> lock(mutex);
	for(const auto &h : hosts)
		if(h.id == id)
			return h;
	return std::nullopt;
}

std::optional<RegisteredHost> HostStore::FindByAddress(const std::string &address) const
{
	std::lock_guard<std::mutex> lock(mutex);
	for(const auto &h : hosts)
		if(h.last_address == address)
			return h;
	return std::nullopt;
}

std::optional<RegisteredHost> HostStore::FindByNickname(const std::string &nickname) const
{
	std::lock_guard<std::mutex> lock(mutex);
	for(const auto &h : hosts)
		if(h.nickname == nickname)
			return h;
	return std::nullopt;
}

void HostStore::Upsert(const RegisteredHost &h)
{
	std::lock_guard<std::mutex> lock(mutex);
	auto it = std::find_if(hosts.begin(), hosts.end(), [&](const RegisteredHost &o) { return o.id == h.id; });
	if(it != hosts.end())
		*it = h;
	else
		hosts.push_back(h);
	SaveLocked();
}

bool HostStore::Remove(const std::string &id)
{
	std::lock_guard<std::mutex> lock(mutex);
	auto it = std::remove_if(hosts.begin(), hosts.end(), [&](const RegisteredHost &o) { return o.id == id; });
	if(it == hosts.end())
		return false;
	hosts.erase(it, hosts.end());
	SaveLocked();
	return true;
}

void HostStore::SetLastAddress(const std::string &id, const std::string &address)
{
	std::lock_guard<std::mutex> lock(mutex);
	for(auto &h : hosts)
	{
		if(h.id == id && h.last_address != address)
		{
			h.last_address = address;
			SaveLocked();
		}
	}
}

std::vector<std::string> HostStore::ManualAddresses() const
{
	std::lock_guard<std::mutex> lock(mutex);
	return manual;
}

bool HostStore::AddManualAddress(const std::string &address)
{
	std::lock_guard<std::mutex> lock(mutex);
	if(std::find(manual.begin(), manual.end(), address) != manual.end())
		return false;
	manual.push_back(address);
	SaveLocked();
	return true;
}

bool HostStore::RemoveManualAddress(const std::string &address)
{
	std::lock_guard<std::mutex> lock(mutex);
	auto it = std::find(manual.begin(), manual.end(), address);
	if(it == manual.end())
		return false;
	manual.erase(it);
	SaveLocked();
	return true;
}

} // namespace bridge
