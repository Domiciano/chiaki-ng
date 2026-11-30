// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#pragma once

#include "frameclock.hpp"
#include <rtc/rtc.hpp>

#include "audioframe.hpp"

#include <atomic>
#include <chrono>
#include <cstdint>
#include <functional>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <utility>
#include <vector>

namespace bridge {

// Largest H.264 RTP fragment: fits the Tailscale MTU (1280) with headers (TS-03).
constexpr size_t kMaxRtpFragment = 1100;

struct PeerOptions
{
	std::string bind_ip;     // BRIDGE_BIND_IP: the only interface ICE gathers on
	std::string announce_ip; // BRIDGE_ANNOUNCE_IP: rewrites the host candidate address
	uint16_t port_min = 50000;
	uint16_t port_max = 50100;
	std::string h264_profile_level_id = "42e01f";
	bool zero_playout_delay = true; // latencyMode "low": render each frame as soon as decoded (TS-13)
	std::string latency_mode = "balanced"; // announced in the offer (a=x-chiaki-latency-mode), TS-13
	std::vector<std::string> allowed_ips;   // only host candidates on these addresses are offered (TS-19)
	std::string lan_ip;                     // to tell a LAN session from a Tailscale one
	double fps = 60;                        // video stamps by frame position (FrameClock, TS-13)
};

struct PeerCallbacks
{
	std::function<void(const std::string &type, const std::string &sdp)> on_local_description;
	std::function<void(const std::string &candidate, const std::string &mid)> on_local_candidate;
	std::function<void(const std::string &state)> on_state; // "connecting" | "connected" | "failed" | "closed"
	std::function<void(const uint8_t *data, size_t size)> on_input;
	std::function<void(const std::string &json)> on_control;
	std::function<void()> on_media_ready; // video track open: ask the console for an IDR
	std::function<void()> on_keyframe_request; // PLI/FIR from the browser
};

// One RTCPeerConnection per stream session (TS-03). The bridge is the offerer.
class WebRtcPeer
{
public:
	WebRtcPeer(PeerOptions options, PeerCallbacks callbacks);
	~WebRtcPeer();

	void Start(); // creates tracks + channels and emits the offer
	void SetRemoteAnswer(const std::string &sdp);
	void AddRemoteCandidate(const std::string &candidate, const std::string &mid);
	void Close();

	// Annex-B H.264 access unit. Thread-safe.
	void SendVideo(const uint8_t *data, size_t size, int32_t frames_lost = 0);
	// One Opus packet, `samples` per channel at 48 kHz. Thread-safe.
	void SendHaptics(const uint8_t *data, size_t size);
	void SendAudio(const uint8_t *data, size_t size, uint32_t samples);
	void SendControl(const std::string &json);

	bool MediaOpen() const { return video_open.load(); }
	// profile-level-id the browser accepted, after SetRemoteAnswer; empty if it rejected the video.
	const std::string &NegotiatedProfile() const { return negotiated_profile; }
	// True if the browser accepted the playout-delay extension and it is being written.
	bool PlayoutDelayActive() const { return playout_delay_active; }
	// True once the browser switched the audio to the `audio` DataChannel.
	bool AudioOverDataChannel() const { return audio_over_dc.load(); }
	// True once a native client (TS-18) opted in: raw haptics and DualSense events instead of rumble.
	bool Native() const { return native.load(); }
	/** Times the video stamps jumped back to arrival time (FrameClock), for the per-second timing log. */
	uint64_t ClockResyncs() const { return clock_resyncs.load(); }
	/** Slowest SendVideo in the last call to TakeMaxSendMs, ms. */
	double TakeMaxSendMs() { return max_send_us.exchange(0) / 1000.0; }
	std::optional<std::chrono::milliseconds> Rtt();
	// Address of the remote ICE candidate in use (the client's Tailscale IP).
	std::optional<std::string> RemoteAddress();
	// Address of the local ICE candidate in use (the LAN or the Tailscale IP of this PC).
	std::optional<std::string> LocalAddress();

private:
	PeerOptions options;
	PeerCallbacks callbacks;
	std::shared_ptr<rtc::PeerConnection> pc;
	std::shared_ptr<rtc::Track> video, audio, mic;
	std::shared_ptr<rtc::RtpPacketizationConfig> video_cfg, audio_cfg;
	std::shared_ptr<rtc::DataChannel> input_dc, control_dc, audio_dc;
	// The browser asked for audio over `audio_dc` (it plays it with its own buffer, TS-13).
	std::atomic<bool> audio_over_dc{false}, native{false};
	uint16_t audio_seq = 0, haptics_seq = 0;
	std::atomic<bool> video_open{false}, audio_open{false}, closed{false};
	std::chrono::steady_clock::time_point t0;
	FrameClock frame_clock{60};
	std::atomic<uint64_t> clock_resyncs{0};
	std::atomic<int64_t> max_send_us{0};
	uint32_t audio_ts = 0;
	std::vector<std::pair<int, std::string>> video_pts; // offered H.264 payload type -> profile-level-id
	std::string negotiated_profile;                     // empty if the browser rejected the video
	bool playout_delay_active = false;
	std::mutex send_mutex;

	std::string RewriteCandidate(const std::string &candidate) const;
};

} // namespace bridge
