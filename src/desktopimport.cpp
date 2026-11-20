// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#include "desktopimport.hpp"
#include "hex.hpp"

#include <cstring>

#ifdef _WIN32
#include <windows.h>
#endif

namespace bridge {

std::optional<std::vector<uint8_t>> DecodeQtByteArray(const std::u16string &s)
{
	static const std::u16string prefix = u"@ByteArray(";
	if(s.size() < prefix.size() + 1 || s.compare(0, prefix.size(), prefix) != 0 || s.back() != u')')
		return std::nullopt;
	std::vector<uint8_t> out;
	for(size_t i = prefix.size(); i + 1 < s.size(); i++)
	{
		if(s[i] > 0xff)
			return std::nullopt;
		out.push_back(static_cast<uint8_t>(s[i]));
	}
	return out;
}

#ifdef _WIN32

static std::optional<std::u16string> RegString(HKEY key, const wchar_t *name)
{
	DWORD type = 0, size = 0;
	if(RegQueryValueExW(key, name, nullptr, &type, nullptr, &size) != ERROR_SUCCESS)
		return std::nullopt;
	if(type != REG_SZ && type != REG_BINARY && type != REG_EXPAND_SZ)
		return std::nullopt;
	std::vector<uint8_t> buf(size);
	if(RegQueryValueExW(key, name, nullptr, &type, buf.data(), &size) != ERROR_SUCCESS)
		return std::nullopt;
	std::u16string s(size / 2, u'\0');
	std::memcpy(s.data(), buf.data(), s.size() * 2);
	while(type != REG_BINARY && !s.empty() && s.back() == u'\0')
		s.pop_back();
	return s;
}

static std::optional<DWORD> RegDword(HKEY key, const wchar_t *name)
{
	DWORD v = 0, size = sizeof(v), type = 0;
	if(RegQueryValueExW(key, name, nullptr, &type, reinterpret_cast<BYTE *>(&v), &size) != ERROR_SUCCESS || type != REG_DWORD)
		return std::nullopt;
	return v;
}

static std::optional<std::vector<uint8_t>> RegBytes(HKEY key, const wchar_t *name)
{
	auto s = RegString(key, name);
	return s ? DecodeQtByteArray(*s) : std::nullopt;
}

static std::string Narrow(const std::u16string &s)
{
	std::string o;
	for(char16_t c : s)
		o += c < 0x80 ? static_cast<char>(c) : '?';
	return o;
}

static std::vector<HKEY> OpenArray(const wchar_t *path, std::vector<std::wstring> *names)
{
	std::vector<HKEY> keys;
	HKEY root;
	if(RegOpenKeyExW(HKEY_CURRENT_USER, path, 0, KEY_READ, &root) != ERROR_SUCCESS)
		return keys;
	for(DWORD i = 0;; i++)
	{
		wchar_t name[256];
		DWORD len = 256;
		if(RegEnumKeyExW(root, i, name, &len, nullptr, nullptr, nullptr, nullptr) != ERROR_SUCCESS)
			break;
		HKEY sub;
		if(RegOpenKeyExW(root, name, 0, KEY_READ, &sub) == ERROR_SUCCESS)
		{
			keys.push_back(sub);
			if(names)
				names->push_back(name);
		}
	}
	RegCloseKey(root);
	return keys;
}

std::vector<RegisteredHost> ImportDesktopHosts(std::string *error)
{
	std::vector<RegisteredHost> out;

	// manual hosts: MAC -> address
	std::vector<std::pair<std::vector<uint8_t>, std::string>> manual;
	for(HKEY k : OpenArray(L"Software\\Chiaki\\Chiaki\\manual_hosts", nullptr))
	{
		auto host = RegString(k, L"host");
		auto mac = RegBytes(k, L"registered_mac");
		if(host && mac)
			manual.emplace_back(*mac, Narrow(*host));
		RegCloseKey(k);
	}

	auto keys = OpenArray(L"Software\\Chiaki\\Chiaki\\registered_hosts", nullptr);
	if(keys.empty() && error)
		*error = "no registered consoles found in HKCU\\Software\\Chiaki\\Chiaki\\registered_hosts";
	for(HKEY k : keys)
	{
		auto mac = RegBytes(k, L"server_mac");
		auto regist_key = RegBytes(k, L"rp_regist_key");
		auto morning = RegBytes(k, L"rp_key");
		auto nick = RegString(k, L"server_nickname");
		auto target = RegDword(k, L"target");
		RegCloseKey(k);
		if(!mac || mac->size() != 6 || !regist_key || regist_key->size() != CHIAKI_SESSION_AUTH_SIZE
			|| !morning || morning->size() != 0x10)
		{
			if(error)
				*error = "a registered console has an unexpected format; skipped";
			continue;
		}
		RegisteredHost h;
		std::memcpy(h.server_mac.data(), mac->data(), 6);
		h.id = HexEncode(h.server_mac.data(), 6);
		std::memcpy(h.regist_key.data(), regist_key->data(), h.regist_key.size());
		std::memcpy(h.morning.data(), morning->data(), h.morning.size());
		h.nickname = nick ? Narrow(*nick) : h.id;
		h.target = static_cast<ChiakiTarget>(target.value_or(CHIAKI_TARGET_PS5_1));
		for(const auto &m : manual)
			if(m.first == *mac)
				h.last_address = m.second;
		out.push_back(h);
	}
	return out;
}

#else

std::vector<RegisteredHost> ImportDesktopHosts(std::string *error)
{
	if(error)
		*error = "desktop import is only implemented on Windows";
	return {};
}

#endif

} // namespace bridge
