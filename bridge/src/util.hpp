// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#pragma once

#include <cstdio>
#include <filesystem>
#include <fstream>
#include <string>
#include <system_error>

#ifndef _WIN32
#include <sys/stat.h>
#endif

namespace bridge {

// Writes via a temp file + rename so a crash never leaves a half-written store.
inline bool WriteFileAtomic(const std::string &path, const std::string &content, bool owner_only)
{
	std::error_code ec;
	auto parent = std::filesystem::path(path).parent_path();
	if(!parent.empty())
		std::filesystem::create_directories(parent, ec);
	std::string tmp = path + ".tmp";
	{
		std::ofstream f(tmp, std::ios::binary | std::ios::trunc);
		if(!f)
			return false;
		f << content;
		if(!f)
			return false;
	}
#ifndef _WIN32
	if(owner_only)
		chmod(tmp.c_str(), 0600);
#else
	(void)owner_only; // the data dir lives in the user's profile; NTFS ACLs apply
#endif
	std::filesystem::rename(tmp, path, ec);
	return !ec;
}

} // namespace bridge
