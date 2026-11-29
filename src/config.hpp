// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace bridge {

// Runtime configuration, read from BRIDGE_* environment variables (TS-02).
struct Config
{
	uint16_t signal_port = 8090;
	std::string signal_bind = "127.0.0.1"; // nginx / tailscale serve proxy to it
	std::string data_dir = "data";
	uint16_t rtc_port_min = 50000;
	uint16_t rtc_port_max = 50100;
	std::string announce_ip; // empty = let ICE pick
	std::string bind_ip;     // empty = all interfaces
	std::string lan_ip;      // BRIDGE_LAN_IP: this PC on the home LAN, for the "lan" connection mode (TS-19)
	std::vector<std::string> manual_hosts;
	std::string log_level = "info";
	std::string tailscale_bin; // empty = autodetect

	static Config FromEnv();
	uint32_t ChiakiLogMask() const;
};

std::vector<std::string> SplitList(const std::string &s);

} // namespace bridge
