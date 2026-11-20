// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#include "registservice.hpp"

#include <cstring>

namespace bridge {

struct RegistService::Job
{
	RegistService *owner = nullptr;
	ChiakiRegist regist = {};
	std::string address;
	Callback cb;
	bool finished = false;
};

RegistService::RegistService(ChiakiLog *log) : log(log) {}

RegistService::~RegistService()
{
	Cancel();
	Reap();
}

void RegistService::Reap()
{
	std::unique_ptr<Job> j;
	{
		std::lock_guard<std::mutex> lock(mutex);
		j = std::move(job);
	}
	if(j)
		chiaki_regist_fini(&j->regist); // joins the regist thread
}

bool RegistService::Start(const std::string &address, uint32_t pin,
	const std::array<uint8_t, CHIAKI_PSN_ACCOUNT_ID_SIZE> &psn_account_id, bool ps5, Callback cb)
{
	{
		std::lock_guard<std::mutex> lock(mutex);
		if(job && !job->finished)
			return false;
	}
	Reap();

	auto j = std::make_unique<Job>();
	j->owner = this;
	j->address = address;
	j->cb = std::move(cb);

	ChiakiRegistInfo info = {};
	info.target = ps5 ? CHIAKI_TARGET_PS5_1 : CHIAKI_TARGET_PS4_10;
	info.host = j->address.c_str();
	info.broadcast = false;
	info.psn_online_id = nullptr;
	std::memcpy(info.psn_account_id, psn_account_id.data(), CHIAKI_PSN_ACCOUNT_ID_SIZE);
	info.pin = pin;
	info.console_pin = 0;
	info.holepunch_info = nullptr;
	info.rudp = nullptr;

	CHIAKI_LOGI(log, "Registering with %s", address.c_str());
	ChiakiErrorCode err = chiaki_regist_start(&j->regist, log, &info, RegistCb, j.get());
	if(err != CHIAKI_ERR_SUCCESS)
	{
		CHIAKI_LOGE(log, "Regist start failed: %s", chiaki_error_string(err));
		return false;
	}
	std::lock_guard<std::mutex> lock(mutex);
	job = std::move(j);
	return true;
}

void RegistService::Cancel()
{
	std::lock_guard<std::mutex> lock(mutex);
	if(job && !job->finished)
		chiaki_regist_stop(&job->regist);
}

void RegistService::RegistCb(ChiakiRegistEvent *event, void *user)
{
	auto j = static_cast<Job *>(user);
	RegistResult r;
	switch(event->type)
	{
		case CHIAKI_REGIST_EVENT_TYPE_FINISHED_SUCCESS:
			r.ok = true;
			r.host = RegisteredHost::FromChiaki(*event->registered_host, j->address);
			break;
		case CHIAKI_REGIST_EVENT_TYPE_FINISHED_CANCELED:
			r.error = "canceled";
			break;
		default:
			r.error = "failed";
			break;
	}
	j->finished = true;
	if(j->cb)
		j->cb(r);
}

} // namespace bridge
