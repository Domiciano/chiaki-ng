// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
//
// chiaki-web-bridge: the only process that talks to the PS5 (TS-02).

#include "config.hpp"
#include "desktopimport.hpp"
#include "hoststore.hpp"
#include "signalserver.hpp"

#include <chiaki/common.h>
#include <chiaki/log.h>

#include <rtc/rtc.hpp>

#include <atomic>
#include <chrono>
#include <csignal>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <filesystem>
#include <mutex>
#include <thread>

static std::atomic<bool> g_quit{false};
static std::mutex g_log_mutex;

static void OnSignal(int) { g_quit = true; }

static void LogCb(ChiakiLogLevel level, const char *msg, void *)
{
	char lvl = 'I';
	switch(level)
	{
		case CHIAKI_LOG_DEBUG: lvl = 'D'; break;
		case CHIAKI_LOG_VERBOSE: lvl = 'V'; break;
		case CHIAKI_LOG_INFO: lvl = 'I'; break;
		case CHIAKI_LOG_WARNING: lvl = 'W'; break;
		case CHIAKI_LOG_ERROR: lvl = 'E'; break;
	}
	std::time_t t = std::time(nullptr);
	char ts[32];
	std::strftime(ts, sizeof(ts), "%H:%M:%S", std::localtime(&t));
	std::lock_guard<std::mutex> lock(g_log_mutex);
	std::fprintf(stderr, "%s [%c] %s\n", ts, lvl, msg);
	std::fflush(stderr);
}

static int ImportDesktop(const bridge::Config &config, ChiakiLog *log)
{
	std::string error;
	auto imported = bridge::ImportDesktopHosts(&error);
	if(!error.empty())
		CHIAKI_LOGW(log, "%s", error.c_str());
	bridge::HostStore store((std::filesystem::path(config.data_dir) / "hosts.json").string());
	store.Load();
	for(const auto &h : imported)
	{
		store.Upsert(h); // secrets are written to hosts.json, never printed
		if(!h.last_address.empty())
			store.AddManualAddress(h.last_address);
		CHIAKI_LOGI(log, "Imported %s (%s) at %s", h.nickname.c_str(), h.id.c_str(),
			h.last_address.empty() ? "(no address)" : h.last_address.c_str());
	}
	return imported.empty() ? 1 : 0;
}

int main(int argc, char **argv)
{
	bridge::Config config = bridge::Config::FromEnv();
	bool import_desktop = false;
	for(int i = 1; i < argc; i++)
	{
		if(!std::strcmp(argv[i], "--version"))
		{
			std::printf("chiaki-web-bridge %s\n", CHIAKI_WEB_VERSION);
			return 0;
		}
		if(!std::strcmp(argv[i], "--import-desktop"))
			import_desktop = true;
		else if(!std::strcmp(argv[i], "--help") || !std::strcmp(argv[i], "-h"))
		{
			std::printf("Usage: chiaki-web-bridge [--import-desktop] [--version]\n"
				"Configuration via BRIDGE_* environment variables (stream-web: specs/v0.1.0/technical/TS-02).\n");
			return 0;
		}
	}

	ChiakiLog log;
	chiaki_log_init(&log, config.ChiakiLogMask(), LogCb, nullptr);

	ChiakiErrorCode err = chiaki_lib_init();
	if(err != CHIAKI_ERR_SUCCESS)
	{
		CHIAKI_LOGE(&log, "chiaki_lib_init failed: %s", chiaki_error_string(err));
		return 1;
	}

	if(import_desktop)
		return ImportDesktop(config, &log);

	rtc::InitLogger(config.log_level == "verbose" ? rtc::LogLevel::Debug : rtc::LogLevel::Warning,
		[](rtc::LogLevel level, std::string message) {
			LogCb(level <= rtc::LogLevel::Error ? CHIAKI_LOG_ERROR
				: level == rtc::LogLevel::Warning ? CHIAKI_LOG_WARNING : CHIAKI_LOG_DEBUG,
				("rtc: " + message).c_str(), nullptr);
		});

	CHIAKI_LOGI(&log, "chiaki-web-bridge %s, data dir %s", CHIAKI_WEB_VERSION, config.data_dir.c_str());
	CHIAKI_LOGI(&log, "ICE bind %s, announce %s, UDP %u-%u",
		config.bind_ip.empty() ? "(all)" : config.bind_ip.c_str(),
		config.announce_ip.empty() ? "(auto)" : config.announce_ip.c_str(), config.rtc_port_min, config.rtc_port_max);
	CHIAKI_LOGI(&log, "LAN connection mode: %s", config.lan_ip.empty() ? "off (BRIDGE_LAN_IP unset)" : config.lan_ip.c_str());

	std::signal(SIGINT, OnSignal);
	std::signal(SIGTERM, OnSignal);

	bridge::SignalServer server(config, &log);
	if(!server.Start())
		return 1;
	while(!g_quit)
		std::this_thread::sleep_for(std::chrono::milliseconds(200));
	CHIAKI_LOGI(&log, "Shutting down");
	server.Stop();
	return 0;
}
