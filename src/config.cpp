// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#include "config.hpp"

#include <chiaki/log.h>

#include <cstdlib>

namespace bridge {

static std::string Env(const char *name, const std::string &def)
{
	const char *v = std::getenv(name);
	return (v && *v) ? std::string(v) : def;
}

static uint16_t EnvPort(const char *name, uint16_t def)
{
	const char *v = std::getenv(name);
	if(!v || !*v)
		return def;
	long p = std::strtol(v, nullptr, 10);
	return (p > 0 && p < 65536) ? static_cast<uint16_t>(p) : def;
}

std::vector<std::string> SplitList(const std::string &s)
{
	std::vector<std::string> out;
	std::string cur;
	for(char c : s)
	{
		if(c == ',' || c == ' ' || c == ';')
		{
			if(!cur.empty())
				out.push_back(cur);
			cur.clear();
		}
		else
			cur += c;
	}
	if(!cur.empty())
		out.push_back(cur);
	return out;
}

Config Config::FromEnv()
{
	Config c;
	c.signal_port = EnvPort("BRIDGE_SIGNAL_PORT", c.signal_port);
	c.signal_bind = Env("BRIDGE_SIGNAL_BIND", c.signal_bind);
	c.data_dir = Env("BRIDGE_DATA_DIR", c.data_dir);
	c.rtc_port_min = EnvPort("BRIDGE_RTC_PORT_MIN", c.rtc_port_min);
	c.rtc_port_max = EnvPort("BRIDGE_RTC_PORT_MAX", c.rtc_port_max);
	c.announce_ip = Env("BRIDGE_ANNOUNCE_IP", "");
	c.bind_ip = Env("BRIDGE_BIND_IP", "");
	c.lan_ip = Env("BRIDGE_LAN_IP", "");
	c.manual_hosts = SplitList(Env("BRIDGE_MANUAL_HOSTS", ""));
	c.log_level = Env("BRIDGE_LOG_LEVEL", c.log_level);
	c.tailscale_bin = Env("BRIDGE_TAILSCALE_BIN", "");
	if(c.rtc_port_max < c.rtc_port_min)
		c.rtc_port_max = c.rtc_port_min;
	return c;
}

uint32_t Config::ChiakiLogMask() const
{
	if(log_level == "verbose" || log_level == "all")
		return CHIAKI_LOG_ALL;
	if(log_level == "debug")
		return CHIAKI_LOG_ALL & ~CHIAKI_LOG_VERBOSE;
	if(log_level == "warning")
		return CHIAKI_LOG_WARNING | CHIAKI_LOG_ERROR;
	if(log_level == "error")
		return CHIAKI_LOG_ERROR;
	return CHIAKI_LOG_INFO | CHIAKI_LOG_WARNING | CHIAKI_LOG_ERROR;
}

} // namespace bridge
