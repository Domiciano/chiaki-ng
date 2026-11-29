// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#pragma once

#include <chiaki/common.h>
#include <chiaki/regist.h>

#include <nlohmann/json.hpp>

#include <array>
#include <mutex>
#include <optional>
#include <string>
#include <vector>

namespace bridge {

// A console registered with the bridge (TS-02 hosts.json). Holds the secrets
// needed to wake and stream: they never leave the host machine.
struct RegisteredHost
{
	std::string id; // server MAC as lowercase hex
	std::string nickname;
	ChiakiTarget target = CHIAKI_TARGET_PS5_1;
	std::array<uint8_t, CHIAKI_SESSION_AUTH_SIZE> regist_key{};
	std::array<uint8_t, 0x10> morning{};
	std::array<uint8_t, 6> server_mac{};
	std::optional<std::array<uint8_t, CHIAKI_PSN_ACCOUNT_ID_SIZE>> psn_account_id;
	std::string last_address;

	bool IsPs5() const { return chiaki_target_is_ps5(target); }
	// Credential for chiaki_discovery_wakeup: the regist key is ASCII hex.
	std::optional<uint64_t> WakeCredential() const;

	static RegisteredHost FromChiaki(const ChiakiRegisteredHost &h, const std::string &address);
};

nlohmann::json HostToJson(const RegisteredHost &h);
std::optional<RegisteredHost> HostFromJson(const nlohmann::json &j);

class HostStore
{
public:
	explicit HostStore(std::string path);

	bool Load();
	bool Save();

	std::vector<RegisteredHost> Hosts() const;
	std::optional<RegisteredHost> Find(const std::string &id) const;
	std::optional<RegisteredHost> FindByAddress(const std::string &address) const;
	std::optional<RegisteredHost> FindByNickname(const std::string &nickname) const;
	void Upsert(const RegisteredHost &h);
	bool Remove(const std::string &id);
	void SetLastAddress(const std::string &id, const std::string &address);

	std::vector<std::string> ManualAddresses() const;
	bool AddManualAddress(const std::string &address);
	bool RemoveManualAddress(const std::string &address);

private:
	std::string path;
	mutable std::mutex mutex;
	std::vector<RegisteredHost> hosts;
	std::vector<std::string> manual;
	bool SaveLocked();
};

} // namespace bridge
