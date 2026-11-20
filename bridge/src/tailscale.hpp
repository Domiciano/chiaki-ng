// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#pragma once

#include <nlohmann/json.hpp>

#include <optional>
#include <string>

namespace bridge {

// Path Tailscale uses to reach a peer IP: "direct", "derp:<region>", "local" (the
// client is this machine) or "unknown". Read from `tailscale status --json` (TS-06).
std::string TailscalePathFromStatus(const nlohmann::json &status, const std::string &peer_ip);

class Tailscale
{
public:
	explicit Tailscale(std::string bin = "");
	std::optional<nlohmann::json> Status() const;
	std::string PathTo(const std::string &peer_ip) const;
	std::optional<std::string> SelfIPv4() const;

private:
	std::string bin;
};

} // namespace bridge
