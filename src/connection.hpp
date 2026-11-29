// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Connection modes (FS-17, TS-19): which path the browser ⇄ bridge leg of a session takes.
//   lan        only the LAN address of this PC is offered as ICE candidate
//   tailscale  only the Tailscale address (the behaviour before TS-19)
//   auto       both; the browser's ICE picks whichever answers (LAN first when both do)
//   internet   bridge ⇄ PS5 through PSN (TS-09), from a node outside the PS5's network

#pragma once

#include <optional>
#include <sstream>
#include <string>
#include <vector>

namespace bridge {

inline bool IsConnectionMode(const std::string &m)
{
	return m == "auto" || m == "lan" || m == "tailscale" || m == "internet";
}

struct ConnectionPlan
{
	std::string bind_ip;                  // empty = all interfaces
	std::string announce_ip;              // rewrite of the host candidate, empty = none
	std::vector<std::string> allowed_ips; // offered candidates must be on one of these; empty = any
};

// tailscale_ip / lan_ip: BRIDGE_BIND_IP (the tunnel) and BRIDGE_LAN_IP. On error, `error` is set
// to a message for the player.
inline std::optional<ConnectionPlan> PlanConnection(const std::string &mode, const std::string &tailscale_ip,
	const std::string &announce_ip, const std::string &lan_ip, std::string *error)
{
	ConnectionPlan p;
	if(mode == "tailscale" || (mode == "auto" && lan_ip.empty()))
	{
		p.bind_ip = tailscale_ip;
		p.announce_ip = announce_ip;
		return p;
	}
	if(mode == "lan")
	{
		if(lan_ip.empty())
		{
			*error = "El modo LAN no está configurado en el PC (falta BRIDGE_LAN_IP).";
			return std::nullopt;
		}
		p.bind_ip = lan_ip;
		p.allowed_ips = {lan_ip};
		return p;
	}
	if(mode == "auto")
	{
		p.allowed_ips = {lan_ip};
		if(!tailscale_ip.empty())
			p.allowed_ips.push_back(tailscale_ip);
		return p;
	}
	if(mode == "internet")
	{
		// Bridge ⇄ PS5 through PSN. The browser usually sits next to this node (a laptop away
		// from home): any local path to it will do.
		return p;
	}
	*error = "Modo de conexión desconocido.";
	return std::nullopt;
}

// Address field of an ICE candidate line ("candidate:<f> <c> <t> <prio> <address> <port> typ ...").
inline std::string CandidateAddress(const std::string &candidate)
{
	std::istringstream in(candidate);
	std::string tok;
	for(int i = 0; i < 5 && (in >> tok); i++)
		if(i == 4)
			return tok;
	return {};
}

inline bool CandidateAllowed(const std::string &candidate, const std::vector<std::string> &allowed)
{
	if(allowed.empty())
		return true;
	std::string a = CandidateAddress(candidate);
	for(const auto &ip : allowed)
		if(a == ip)
			return true;
	return false;
}

// Which mode a running session actually uses, from the local address of the selected pair.
inline std::string ConnectionOf(const std::string &local_ip, const std::string &lan_ip)
{
	return !lan_ip.empty() && local_ip == lan_ip ? "lan" : "tailscale";
}

} // namespace bridge
