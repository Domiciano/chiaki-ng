// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#pragma once

#include <chiaki/session.h>

#include <nlohmann/json.hpp>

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

	ChiakiConnectVideoProfile VideoProfile() const;
};

nlohmann::json SettingsToJson(const StreamSettings &s);
// Returns an error message if the payload is invalid (CA-06.3).
std::optional<std::string> SettingsFromJson(const nlohmann::json &j, StreamSettings &out);

class SettingsStore
{
public:
	explicit SettingsStore(std::string path);
	bool Load();
	StreamSettings Get() const;
	bool Set(const StreamSettings &s);

private:
	std::string path;
	mutable std::mutex mutex;
	StreamSettings settings;
};

} // namespace bridge
