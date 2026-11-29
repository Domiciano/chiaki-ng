// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#pragma once

#include <chiaki/session.h>

#include <nlohmann/json.hpp>

#include <map>
#include <mutex>
#include <optional>
#include <string>

namespace bridge {

// Stream settings kept by the bridge (FS-06). Dead zone and overlay are browser-side.
struct StreamSettings
{
	std::string resolution = "720p"; // 360p, 540p, 720p, 1080p
	int fps = 60;                    // 30, 60
	int bitrate_kbps = 0;            // 0 = automatic (preset), else 2000..50000
	std::string latency_mode = "balanced"; // "low" (playout-delay 0/0), "balanced" or "smooth" (TS-13)
	bool port_guessing = false;           // internet mode: chiaki-ng port guessing for strict NATs
	std::string connection_mode = "auto";  // "auto", "lan", "tailscale" or "internet" (FS-17, TS-19)

	ChiakiConnectVideoProfile VideoProfile() const;
};

nlohmann::json SettingsToJson(const StreamSettings &s);
// Returns an error message if the payload is invalid (CA-06.3).
std::optional<std::string> SettingsFromJson(const nlohmann::json &j, StreamSettings &out);

// Defaults plus optional per-console overrides, keyed by host id. settings.json:
//   { "resolution": ..., "fps": ..., "bitrateKbps": ..., "hosts": { "<hostId>": { ... } } }
class SettingsStore
{
public:
	explicit SettingsStore(std::string path);
	bool Load();
	StreamSettings Get() const; // defaults
	bool Set(const StreamSettings &s);
	// Effective settings for a console: its own if it has them, else the defaults.
	StreamSettings Get(const std::string &host_id) const;
	bool HasHost(const std::string &host_id) const;
	bool SetHost(const std::string &host_id, const StreamSettings &s);
	bool ClearHost(const std::string &host_id);

private:
	std::string path;
	mutable std::mutex mutex;
	StreamSettings settings;
	std::map<std::string, StreamSettings> hosts;

	bool Save(); // caller holds mutex
};

} // namespace bridge
