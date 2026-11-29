// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// PlayStation Network sign-in for the "internet" connection mode (TS-08, TS-19): the same OAuth
// flow as chiaki-ng (gui/include/psnaccountid.h, gui/src/psntoken.cpp, psnaccountid.cpp), in
// libcurl instead of Qt. The player signs in on Sony's page; the bridge never sees the password,
// only the code in the redirect URL, which it trades for tokens kept in psn.json.

#pragma once

#include <nlohmann/json.hpp>

#include <cstdint>
#include <mutex>
#include <optional>
#include <string>

namespace bridge {

struct PsnTokens
{
	std::string access_token;
	std::string refresh_token;
	int64_t expires_at = 0; // unix seconds
	std::string account_id; // base64 of the 8-byte little-endian user id (FS-03 R3)
};

nlohmann::json PsnTokensToJson(const PsnTokens &t);
std::optional<PsnTokens> PsnTokensFromJson(const nlohmann::json &j);

// Sony's sign-in page, with a fresh client device id (chiaki-ng: QmlBackend::psnLoginUrl).
std::string PsnLoginUrl();
// The `code` in a redirect to https://remoteplay.dl.playstation.net/remoteplay/redirect?...code=...
// Anything else (another host, no code) is rejected before calling Sony.
std::optional<std::string> PsnCodeFromRedirect(const std::string &url);
// user_id (decimal) -> base64 of its 8 little-endian bytes, as chiaki-ng stores it.
std::optional<std::string> PsnAccountIdFromUserId(const std::string &user_id);

// psn.json in the data dir (secrets: never logged).
class PsnStore
{
public:
	explicit PsnStore(std::string path);
	bool Load();
	std::optional<PsnTokens> Get() const;
	bool Set(const PsnTokens &t);
	bool Clear();

	// Exchanges a redirect URL for tokens and the account id; blocking (HTTP), call off the loop.
	bool Link(const std::string &redirect_url, std::string *error);
	// A valid access token, refreshed first if it expires within 5 minutes; blocking.
	std::optional<std::string> AccessToken(std::string *error);

private:
	std::string path;
	mutable std::mutex mutex;
	std::optional<PsnTokens> tokens;
	bool Save(); // caller holds mutex
};

} // namespace bridge
