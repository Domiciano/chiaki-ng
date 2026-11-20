// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#pragma once

#include "hoststore.hpp"

#include <optional>
#include <string>
#include <vector>

namespace bridge {

// Decodes a QSettings "@ByteArray(...)" value given as UTF-16 code units (how Qt stores
// QByteArray in the Windows registry, both as REG_SZ and as REG_BINARY).
std::optional<std::vector<uint8_t>> DecodeQtByteArray(const std::u16string &s);

// Imports consoles registered with the chiaki-ng desktop app (HKCU\Software\Chiaki\Chiaki)
// so the regist key never has to be copied by hand. Windows only; empty elsewhere.
std::vector<RegisteredHost> ImportDesktopHosts(std::string *error);

} // namespace bridge
