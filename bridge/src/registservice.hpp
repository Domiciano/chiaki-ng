// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#pragma once

#include "hoststore.hpp"

#include <chiaki/log.h>
#include <chiaki/regist.h>

#include <array>
#include <functional>
#include <memory>
#include <mutex>
#include <optional>
#include <string>

namespace bridge {

struct RegistResult
{
	bool ok = false;
	std::optional<RegisteredHost> host;
	std::string error; // "failed" | "canceled" | "busy" | ...
};

// Registration with the console PIN (FS-03). The PIN is never logged (FS-03 R2).
class RegistService
{
public:
	using Callback = std::function<void(const RegistResult &)>;
	explicit RegistService(ChiakiLog *log);
	~RegistService();

	bool Start(const std::string &address, uint32_t pin,
		const std::array<uint8_t, CHIAKI_PSN_ACCOUNT_ID_SIZE> &psn_account_id, bool ps5, Callback cb);
	void Cancel();

private:
	struct Job;
	ChiakiLog *log;
	std::mutex mutex;
	std::unique_ptr<Job> job;
	static void RegistCb(ChiakiRegistEvent *event, void *user);
	void Reap();
};

} // namespace bridge
