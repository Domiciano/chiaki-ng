// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#include "settingsstore.hpp"
#include "util.hpp"

#include <fstream>

namespace bridge {

static bool ResolutionPreset(const std::string &r, ChiakiVideoResolutionPreset &out)
{
	if(r == "360p") { out = CHIAKI_VIDEO_RESOLUTION_PRESET_360p; return true; }
	if(r == "540p") { out = CHIAKI_VIDEO_RESOLUTION_PRESET_540p; return true; }
	if(r == "720p") { out = CHIAKI_VIDEO_RESOLUTION_PRESET_720p; return true; }
	if(r == "1080p") { out = CHIAKI_VIDEO_RESOLUTION_PRESET_1080p; return true; }
	return false;
}

ChiakiConnectVideoProfile StreamSettings::VideoProfile() const
{
	ChiakiVideoResolutionPreset res = CHIAKI_VIDEO_RESOLUTION_PRESET_720p;
	ResolutionPreset(resolution, res);
	ChiakiConnectVideoProfile p = {};
	chiaki_connect_video_profile_preset(&p, res, fps == 30 ? CHIAKI_VIDEO_FPS_PRESET_30 : CHIAKI_VIDEO_FPS_PRESET_60);
	if(bitrate_kbps > 0)
		p.bitrate = static_cast<unsigned int>(bitrate_kbps);
	p.codec = CHIAKI_CODEC_H264; // forced in v0.1.0 (TS-02)
	return p;
}

nlohmann::json SettingsToJson(const StreamSettings &s)
{
	return {{"resolution", s.resolution}, {"fps", s.fps}, {"bitrateKbps", s.bitrate_kbps}};
}

std::optional<std::string> SettingsFromJson(const nlohmann::json &j, StreamSettings &out)
{
	if(!j.is_object())
		return "settings must be an object";
	StreamSettings s = out;
	if(j.contains("resolution"))
	{
		ChiakiVideoResolutionPreset tmp;
		if(!j["resolution"].is_string() || !ResolutionPreset(j["resolution"].get<std::string>(), tmp))
			return "resolution must be 360p, 540p, 720p or 1080p";
		s.resolution = j["resolution"].get<std::string>();
	}
	if(j.contains("fps"))
	{
		if(!j["fps"].is_number_integer() || (j["fps"] != 30 && j["fps"] != 60))
			return "fps must be 30 or 60";
		s.fps = j["fps"].get<int>();
	}
	if(j.contains("bitrateKbps"))
	{
		if(!j["bitrateKbps"].is_number_integer())
			return "bitrateKbps must be an integer";
		int b = j["bitrateKbps"].get<int>();
		if(b != 0 && (b < 2000 || b > 50000))
			return "bitrateKbps must be 0 (auto) or 2000..50000";
		s.bitrate_kbps = b;
	}
	out = s;
	return std::nullopt;
}

SettingsStore::SettingsStore(std::string path) : path(std::move(path)) {}

bool SettingsStore::Load()
{
	std::lock_guard<std::mutex> lock(mutex);
	std::ifstream f(path);
	if(!f)
		return true;
	nlohmann::json j = nlohmann::json::parse(f, nullptr, false);
	if(j.is_discarded())
		return false;
	StreamSettings s;
	if(SettingsFromJson(j, s))
		return false;
	settings = s;
	return true;
}

StreamSettings SettingsStore::Get() const
{
	std::lock_guard<std::mutex> lock(mutex);
	return settings;
}

bool SettingsStore::Set(const StreamSettings &s)
{
	std::lock_guard<std::mutex> lock(mutex);
	settings = s;
	return WriteFileAtomic(path, SettingsToJson(s).dump(2) + "\n", false);
}

} // namespace bridge
