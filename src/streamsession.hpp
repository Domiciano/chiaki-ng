// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#pragma once

#include "h264.hpp"
#include "hoststore.hpp"
#include "inputcodec.hpp"
#include "settingsstore.hpp"
#include "tailscale.hpp"
#include "usagestore.hpp"
#include "hapticsrumble.hpp"
#include "webrtcpeer.hpp"

#include <chiaki/session.h>
#include <chiaki/remote/holepunch.h>

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <functional>
#include <memory>
#include <mutex>
#include <string>
#include <thread>

namespace bridge {

struct SessionEvents
{
	std::function<void(const std::string &type, const std::string &sdp)> on_local_description;
	std::function<void(const std::string &candidate, const std::string &mid)> on_local_candidate;
	std::function<void(const std::string &state)> on_state; // "connecting" | "streaming"
	std::function<void(bool incorrect)> on_pin_request;
	// Called once, from any thread. The owner must then destroy the session off that thread.
	std::function<void(const std::string &reason, const std::string &text)> on_ended;
};

// "internet" mode (TS-09, TS-19): reach the console through PSN instead of the LAN.
struct PsnConnect
{
	std::string token;      // PSN access token, fresh
	std::string duid_hex;   // the console's device id, from chiaki_holepunch_list_devices
	std::string account_id; // base64, 8 bytes
	bool port_guessing = false;
};

// One ChiakiSession with the console bridged to one WebRtcPeer (TS-02, TS-03).
class StreamSession
{
public:
	StreamSession(ChiakiLog *log, PeerOptions peer_options, const Tailscale *tailscale, SessionEvents events);
	~StreamSession(); // stops and joins

	bool Start(const RegisteredHost &host, const std::string &address, const StreamSettings &settings, std::string *error,
		const PsnConnect *psn = nullptr);
	void Stop(bool sleep);

	void OnRemoteAnswer(const std::string &sdp);
	void OnRemoteCandidate(const std::string &candidate, const std::string &mid);
	void SetLoginPin(const std::string &pin);

	// Estimated bytes on the wire to/from the browser so far (payload + per-packet overhead).
	SessionUsage Usage() const { return {wire_down.load(), wire_up.load()}; }

private:
	ChiakiLog *log;
	PeerOptions peer_options;
	const Tailscale *tailscale;
	SessionEvents events;

	ChiakiSession session = {};
	bool session_inited = false;
	std::atomic<bool> session_started{false};
	// internet mode: the hole punching runs on its own thread before chiaki_session_start
	ChiakiHolepunchSession holepunch = nullptr;
	std::atomic<bool> psn_connecting{false};
	std::thread psn_thread;
	void PsnConnectAndStart(std::string duid_hex);
	std::string host_address;
	ChiakiConnectVideoProfile profile = {};
	std::string latency_mode = "balanced";
	bool zero_playout_delay = false;
	HapticsRumble haptics;
	std::mutex haptics_mutex;

	std::mutex peer_mutex;
	std::unique_ptr<WebRtcPeer> peer;
	h264::ParameterSetCache param_cache;
	std::atomic<bool> chiaki_connected{false}, peer_connected{false}, streaming_reported{false};
	std::atomic<bool> ended{false};
	std::atomic<int64_t> last_idr_request_ms{0};
	std::atomic<bool> peer_thread_started{false};
	std::thread peer_thread;

	InputSequencer input_seq;
	std::mutex input_mutex;

	uint32_t audio_frame_size = 480;

	// stats (TS-03 `stats`)
	std::atomic<uint64_t> stat_frames{0}, stat_bytes{0};
	// Frame timing from the console, logged each second while something is off (hitch hunt).
	std::atomic<int64_t> last_frame_us{0}, max_gap_us{0};
	std::atomic<uint32_t> long_gaps{0};
	std::atomic<int64_t> stat_frames_lost{0};
	std::atomic<uint64_t> wire_down{0}, wire_up{0}; // data usage (usage.json)
	std::thread stats_thread;
	std::mutex stats_mutex;
	std::condition_variable stats_cv;
	bool stats_stop = false;

	void CreatePeer(const std::string &profile_level_id);
	void RequestIdr();
	void MaybeReportStreaming();
	void End(const std::string &reason, const std::string &text);
	void StatsLoop();
	void HandleControl(const std::string &json);
	void HandleInput(const uint8_t *data, size_t size);

	static bool VideoCb(uint8_t *buf, size_t size, int32_t frames_lost, bool recovered, void *user);
	static void AudioHeaderCb(ChiakiAudioHeader *header, void *user);
	static void AudioFrameCb(uint8_t *buf, size_t size, void *user);
	static void EventCb(ChiakiEvent *event, void *user);
	static void HapticsFrameCb(uint8_t *buf, size_t size, void *user);
};

} // namespace bridge
