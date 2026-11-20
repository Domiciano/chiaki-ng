// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#pragma once

#include <cstdint>
#include <optional>
#include <string>
#include <vector>

namespace bridge {

std::string HexEncode(const uint8_t *data, size_t size);
inline std::string HexEncode(const std::vector<uint8_t> &v) { return HexEncode(v.data(), v.size()); }
std::optional<std::vector<uint8_t>> HexDecode(const std::string &hex);

std::string Base64Encode(const uint8_t *data, size_t size);
std::optional<std::vector<uint8_t>> Base64Decode(const std::string &b64);

} // namespace bridge
