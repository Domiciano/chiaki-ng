// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#include "tailscale.hpp"

#include <array>
#include <cstdio>
#include <filesystem>

#ifdef _WIN32
#define popen _popen
#define pclose _pclose
#endif

namespace bridge {

static bool HasIp(const nlohmann::json &node, const std::string &ip)
{
	for(const auto &a : node.value("TailscaleIPs", nlohmann::json::array()))
		if(a.is_string() && a.get<std::string>() == ip)
			return true;
	return false;
}

std::string TailscalePathFromStatus(const nlohmann::json &status, const std::string &peer_ip)
{
	if(!status.is_object() || peer_ip.empty())
		return "unknown";
	if(status.contains("Self") && HasIp(status["Self"], peer_ip))
		return "local";
	if(!status.contains("Peer") || !status["Peer"].is_object())
		return "unknown";
	for(const auto &kv : status["Peer"].items())
	{
		const auto &p = kv.value();
		if(!HasIp(p, peer_ip))
			continue;
		// CurAddr is the direct UDP endpoint in use; empty means traffic goes via DERP.
		std::string cur = p.value("CurAddr", std::string());
		if(!cur.empty())
			return "direct";
		std::string relay = p.value("Relay", std::string());
		return relay.empty() ? "unknown" : "derp:" + relay;
	}
	return "unknown";
}

Tailscale::Tailscale(std::string b) : bin(std::move(b))
{
	if(!bin.empty())
		return;
#ifdef _WIN32
	const char *def = "C:\\Program Files\\Tailscale\\tailscale.exe";
	std::error_code ec;
	bin = std::filesystem::exists(def, ec) ? std::string("\"") + def + "\"" : "tailscale";
#else
	bin = "tailscale";
#endif
}

std::optional<nlohmann::json> Tailscale::Status() const
{
	std::string cmd = bin + " status --json";
#ifdef _WIN32
	cmd = "\"" + cmd + "\""; // cmd.exe strips the outer quotes
#endif
	FILE *f = popen(cmd.c_str(), "r");
	if(!f)
		return std::nullopt;
	std::string out;
	std::array<char, 4096> buf;
	size_t n;
	while((n = fread(buf.data(), 1, buf.size(), f)) > 0)
		out.append(buf.data(), n);
	pclose(f);
	auto j = nlohmann::json::parse(out, nullptr, false);
	if(j.is_discarded())
		return std::nullopt;
	return j;
}

std::string Tailscale::PathTo(const std::string &peer_ip) const
{
	auto s = Status();
	return s ? TailscalePathFromStatus(*s, peer_ip) : "unknown";
}

std::optional<std::string> Tailscale::SelfIPv4() const
{
	auto s = Status();
	if(!s || !s->contains("Self"))
		return std::nullopt;
	for(const auto &a : (*s)["Self"].value("TailscaleIPs", nlohmann::json::array()))
		if(a.is_string() && a.get<std::string>().find('.') != std::string::npos)
			return a.get<std::string>();
	return std::nullopt;
}

} // namespace bridge
