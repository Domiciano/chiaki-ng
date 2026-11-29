// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#include "psnauth.hpp"
#include "hex.hpp"
#include "util.hpp"

#include <chiaki/remote/holepunch.h>
#include <curl/curl.h>

#include <chrono>
#include <cstdio>
#include <filesystem>
#include <fstream>

namespace bridge {

namespace {

// chiaki-ng gui/include/psnaccountid.h (the PS Remote Play app's client).
const char *kClientId = "ba495a24-818c-472b-b12d-ff231c1b5745";
const char *kClientSecret = "mvaiZkRsAsI1IBkY";
const char *kTokenUrl = "https://auth.api.sonyentertainmentnetwork.com/2.0/oauth/token";
const char *kRedirect = "https://remoteplay.dl.playstation.net/remoteplay/redirect";
const char *kScope = "psn:clientapp referenceDataService:countryConfig.read pushNotification:webSocket.desktop.connect sessionManager:remotePlaySession.system.update";

int64_t Now()
{
	return std::chrono::duration_cast<std::chrono::seconds>(std::chrono::system_clock::now().time_since_epoch()).count();
}

size_t Collect(char *ptr, size_t size, size_t n, void *user)
{
	static_cast<std::string *>(user)->append(ptr, size * n);
	return size * n;
}

// POST (body non-null) or GET with the client's basic auth. Returns the HTTP status, 0 on a
// transport error.
long Request(const std::string &url, const std::string *body, std::string *out)
{
	CURL *c = curl_easy_init();
	if(!c)
		return 0;
	curl_easy_setopt(c, CURLOPT_URL, url.c_str());
	curl_easy_setopt(c, CURLOPT_HTTPAUTH, CURLAUTH_BASIC);
	curl_easy_setopt(c, CURLOPT_USERNAME, kClientId);
	curl_easy_setopt(c, CURLOPT_PASSWORD, kClientSecret);
	curl_easy_setopt(c, CURLOPT_WRITEFUNCTION, Collect);
	curl_easy_setopt(c, CURLOPT_WRITEDATA, out);
	curl_easy_setopt(c, CURLOPT_TIMEOUT, 20L);
	curl_slist *headers = nullptr;
	if(body)
	{
		headers = curl_slist_append(headers, "Content-Type: application/x-www-form-urlencoded");
		curl_easy_setopt(c, CURLOPT_POSTFIELDS, body->c_str());
		curl_easy_setopt(c, CURLOPT_POSTFIELDSIZE, static_cast<long>(body->size()));
	}
	else
		headers = curl_slist_append(headers, "Accept: application/json");
	curl_easy_setopt(c, CURLOPT_HTTPHEADER, headers);
	long status = 0;
	if(curl_easy_perform(c) == CURLE_OK)
		curl_easy_getinfo(c, CURLINFO_RESPONSE_CODE, &status);
	curl_slist_free_all(headers);
	curl_easy_cleanup(c);
	return status;
}

std::string UrlEncode(const std::string &s)
{
	std::string out;
	for(unsigned char ch : s)
	{
		if(std::isalnum(ch) || ch == '-' || ch == '_' || ch == '.' || ch == '~')
			out += static_cast<char>(ch);
		else
		{
			char buf[4];
			std::snprintf(buf, sizeof(buf), "%%%02X", ch);
			out += buf;
		}
	}
	return out;
}

// Trades a grant (authorization_code or refresh_token) for tokens, like PSNToken (psntoken.cpp).
bool TokenRequest(const std::string &grant, PsnTokens &t, std::string *error)
{
	std::string body = grant + "&scope=" + UrlEncode(kScope) + "&redirect_uri=" + UrlEncode(kRedirect);
	std::string resp;
	long status = Request(kTokenUrl, &body, &resp);
	auto j = nlohmann::json::parse(resp, nullptr, false);
	if(status != 200 || j.is_discarded() || !j.contains("access_token"))
	{
		if(error)
			*error = status ? "PlayStation rechazó el inicio de sesión (HTTP " + std::to_string(status) + "). Vuelve a iniciar sesión."
							: "No se pudo contactar con PlayStation Network.";
		return false;
	}
	t.access_token = j.value("access_token", std::string());
	if(j.contains("refresh_token"))
		t.refresh_token = j.value("refresh_token", std::string());
	t.expires_at = Now() + j.value("expires_in", 3600);
	return true;
}

} // namespace

nlohmann::json PsnTokensToJson(const PsnTokens &t)
{
	return {{"accessToken", t.access_token}, {"refreshToken", t.refresh_token}, {"expiresAt", t.expires_at}, {"accountId", t.account_id}};
}

std::optional<PsnTokens> PsnTokensFromJson(const nlohmann::json &j)
{
	if(!j.is_object() || !j.contains("refreshToken") || !j["refreshToken"].is_string())
		return std::nullopt;
	PsnTokens t;
	t.access_token = j.value("accessToken", std::string());
	t.refresh_token = j.value("refreshToken", std::string());
	t.expires_at = j.value("expiresAt", int64_t(0));
	t.account_id = j.value("accountId", std::string());
	return t;
}

std::string PsnLoginUrl()
{
	char duid[CHIAKI_DUID_STR_SIZE];
	size_t size = sizeof(duid);
	if(chiaki_holepunch_generate_client_device_uid(duid, &size) != CHIAKI_ERR_SUCCESS)
		duid[0] = '\0';
	return std::string("https://auth.api.sonyentertainmentnetwork.com/2.0/oauth/authorize?service_entity=urn:service-entity:psn"
		"&response_type=code&client_id=") + kClientId + "&redirect_uri=" + kRedirect + "&scope=" + UrlEncode(kScope) +
		"&request_locale=es_ES&ui=pr&service_logo=ps&layout_type=popup&smcid=remoteplay&prompt=always&PlatformPrivacyWs1=minimal&duid=" + duid + "&";
}

std::optional<std::string> PsnCodeFromRedirect(const std::string &url)
{
	const std::string prefix = std::string(kRedirect) + "?";
	if(url.rfind(prefix, 0) != 0)
		return std::nullopt;
	std::string query = url.substr(prefix.size());
	size_t hash = query.find('#');
	if(hash != std::string::npos)
		query.resize(hash);
	size_t pos = 0;
	while(pos <= query.size())
	{
		size_t amp = query.find('&', pos);
		std::string kv = query.substr(pos, amp == std::string::npos ? std::string::npos : amp - pos);
		if(kv.rfind("code=", 0) == 0 && kv.size() > 5)
		{
			std::string code = kv.substr(5);
			for(char ch : code)
				if(!(std::isalnum(static_cast<unsigned char>(ch)) || ch == '-' || ch == '_' || ch == '.' || ch == '~'))
					return std::nullopt;
			return code;
		}
		if(amp == std::string::npos)
			break;
		pos = amp + 1;
	}
	return std::nullopt;
}

std::optional<std::string> PsnAccountIdFromUserId(const std::string &user_id)
{
	if(user_id.empty() || user_id.size() > 20)
		return std::nullopt;
	uint64_t v = 0;
	for(char ch : user_id)
	{
		if(ch < '0' || ch > '9')
			return std::nullopt;
		v = v * 10 + static_cast<uint64_t>(ch - '0');
	}
	uint8_t bytes[8];
	for(int i = 0; i < 8; i++)
		bytes[i] = static_cast<uint8_t>(v >> (8 * i));
	return Base64Encode(bytes, sizeof(bytes));
}

PsnStore::PsnStore(std::string path) : path(std::move(path)) {}

bool PsnStore::Load()
{
	std::lock_guard<std::mutex> lock(mutex);
	std::ifstream f(path);
	if(!f)
		return false;
	auto j = nlohmann::json::parse(f, nullptr, false);
	tokens = j.is_discarded() ? std::nullopt : PsnTokensFromJson(j);
	return tokens.has_value();
}

std::optional<PsnTokens> PsnStore::Get() const
{
	std::lock_guard<std::mutex> lock(mutex);
	return tokens;
}

bool PsnStore::Set(const PsnTokens &t)
{
	std::lock_guard<std::mutex> lock(mutex);
	tokens = t;
	return Save();
}

bool PsnStore::Clear()
{
	std::lock_guard<std::mutex> lock(mutex);
	tokens.reset();
	std::error_code ec;
	std::filesystem::remove(path, ec);
	return !ec;
}

bool PsnStore::Save()
{
	if(!tokens)
		return false;
	return WriteFileAtomic(path, PsnTokensToJson(*tokens).dump(2), true);
}

bool PsnStore::Link(const std::string &redirect_url, std::string *error)
{
	auto code = PsnCodeFromRedirect(redirect_url);
	if(!code)
	{
		if(error)
			*error = "Esa no es la dirección de PlayStation con el código. Copia la dirección completa de la página en blanco a la que llegas tras iniciar sesión.";
		return false;
	}
	PsnTokens t;
	if(!TokenRequest("grant_type=authorization_code&code=" + *code, t, error))
		return false;
	// The account id comes from the token info (psnaccountid.cpp: TOKEN_URL/<access_token>).
	std::string resp;
	long status = Request(std::string(kTokenUrl) + "/" + t.access_token, nullptr, &resp);
	auto j = nlohmann::json::parse(resp, nullptr, false);
	auto id = (status == 200 && !j.is_discarded()) ? PsnAccountIdFromUserId(j.value("user_id", std::string())) : std::nullopt;
	if(!id)
	{
		if(error)
			*error = "PlayStation no devolvió el ID de la cuenta.";
		return false;
	}
	t.account_id = *id;
	return Set(t);
}

std::optional<std::string> PsnStore::AccessToken(std::string *error)
{
	auto t = Get();
	if(!t)
	{
		if(error)
			*error = "Inicia sesión en PlayStation en Ajustes para usar el modo Internet.";
		return std::nullopt;
	}
	if(t->expires_at - Now() > 300 && !t->access_token.empty())
		return t->access_token;
	if(!TokenRequest("grant_type=refresh_token&refresh_token=" + UrlEncode(t->refresh_token), *t, error))
		return std::nullopt;
	Set(*t);
	return t->access_token;
}

} // namespace bridge
