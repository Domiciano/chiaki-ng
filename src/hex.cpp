// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#include "hex.hpp"

namespace bridge {

static const char HEX[] = "0123456789abcdef";
static const char B64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

std::string HexEncode(const uint8_t *data, size_t size)
{
	std::string s;
	s.reserve(size * 2);
	for(size_t i = 0; i < size; i++)
	{
		s += HEX[data[i] >> 4];
		s += HEX[data[i] & 0xf];
	}
	return s;
}

static int HexVal(char c)
{
	if(c >= '0' && c <= '9') return c - '0';
	if(c >= 'a' && c <= 'f') return c - 'a' + 10;
	if(c >= 'A' && c <= 'F') return c - 'A' + 10;
	return -1;
}

std::optional<std::vector<uint8_t>> HexDecode(const std::string &hex)
{
	if(hex.size() % 2)
		return std::nullopt;
	std::vector<uint8_t> out(hex.size() / 2);
	for(size_t i = 0; i < out.size(); i++)
	{
		int hi = HexVal(hex[2 * i]), lo = HexVal(hex[2 * i + 1]);
		if(hi < 0 || lo < 0)
			return std::nullopt;
		out[i] = static_cast<uint8_t>((hi << 4) | lo);
	}
	return out;
}

std::string Base64Encode(const uint8_t *data, size_t size)
{
	std::string s;
	size_t i = 0;
	for(; i + 2 < size; i += 3)
	{
		uint32_t v = (uint32_t(data[i]) << 16) | (uint32_t(data[i + 1]) << 8) | data[i + 2];
		s += B64[(v >> 18) & 63]; s += B64[(v >> 12) & 63]; s += B64[(v >> 6) & 63]; s += B64[v & 63];
	}
	if(i + 1 == size)
	{
		uint32_t v = uint32_t(data[i]) << 16;
		s += B64[(v >> 18) & 63]; s += B64[(v >> 12) & 63]; s += "==";
	}
	else if(i + 2 == size)
	{
		uint32_t v = (uint32_t(data[i]) << 16) | (uint32_t(data[i + 1]) << 8);
		s += B64[(v >> 18) & 63]; s += B64[(v >> 12) & 63]; s += B64[(v >> 6) & 63]; s += '=';
	}
	return s;
}

std::optional<std::vector<uint8_t>> Base64Decode(const std::string &b64)
{
	std::vector<uint8_t> out;
	uint32_t acc = 0;
	int bits = 0;
	size_t pad = 0;
	for(char c : b64)
	{
		if(c == '=') { pad++; continue; }
		if(pad)
			return std::nullopt;
		const char *p = nullptr;
		for(const char *q = B64; *q; q++)
			if(*q == c) { p = q; break; }
		if(!p)
			return std::nullopt;
		acc = (acc << 6) | uint32_t(p - B64);
		bits += 6;
		if(bits >= 8)
		{
			bits -= 8;
			out.push_back(static_cast<uint8_t>((acc >> bits) & 0xff));
		}
	}
	if(pad > 2)
		return std::nullopt;
	return out;
}

} // namespace bridge
