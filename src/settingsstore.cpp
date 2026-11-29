// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#include "settingsstore.hpp"
#include "connection.hpp"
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
	return {{"resolution", s.resolution}, {"fps", s.fps}, {"bitrateKbps", s.bitrate_kbps}, {"latencyMode", s.latency_mode}, {"connectionMode", s.connection_mode}, {"portGuessing", s.port_guessing}};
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
	if(j.contains("portGuessing"))
	{
		if(!j["portGuessing"].is_boolean())
			return "portGuessing must be a boolean";
		s.port_guessing = j["portGuessing"].get<bool>();
	}
	if(j.contains("connectionMode"))
	{
		if(!j["connectionMode"].is_string() || !IsConnectionMode(j["connectionMode"].get<std::string>()))
			return "connectionMode must be auto, lan, tailscale or internet";
		s.connection_mode = j["connectionMode"].get<std::string>();
	}
	if(j.contains("latencyMode"))
	{
		if(!j["latencyMode"].is_string() || (j["latencyMode"] != "low" && j["latencyMode"] != "balanced" && j["latencyMode"] != "smooth"))
			return "latencyMode must be low, balanced or smooth";
		s.latency_mode = j["latencyMode"].get<std::string>();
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
	std::map<std::string, StreamSettings> h;
	if(j.contains("hosts") && j["hosts"].is_object())
	{
		for(const auto &[id, hj] : j["hosts"].items())
		{
			StreamSettings hs = s;
			if(!SettingsFromJson(hj, hs))
				h[id] = hs;
		}
	}
	settings = s;
	hosts = std::move(h);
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
	return Save();
}

StreamSettings SettingsStore::Get(const std::string &host_id) const
{
	std::lock_guard<std::mutex> lock(mutex);
	auto it = hosts.find(host_id);
	return it != hosts.end() ? it->second : settings;
}

bool SettingsStore::HasHost(const std::string &host_id) const
{
	std::lock_guard<std::mutex> lock(mutex);
	return hosts.count(host_id) > 0;
}

bool SettingsStore::SetHost(const std::string &host_id, const StreamSettings &s)
{
	std::lock_guard<std::mutex> lock(mutex);
	hosts[host_id] = s;
	return Save();
}

bool SettingsStore::ClearHost(const std::string &host_id)
{
	std::lock_guard<std::mutex> lock(mutex);
	if(!hosts.erase(host_id))
		return true;
	return Save();
}

bool SettingsStore::Save()
{
	nlohmann::json j = SettingsToJson(settings);
	if(!hosts.empty())
	{
		nlohmann::json h = nlohmann::json::object();
		for(const auto &[id, hs] : hosts)
			h[id] = SettingsToJson(hs);
		j["hosts"] = h;
	}
	return WriteFileAtomic(path, j.dump(2) + "\n", false);
}

} // namespace bridge
