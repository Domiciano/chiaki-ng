// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Wire formats of the node transport (TS-18): what chiaki-web-bridge sends and expects.
// Plain C++ without Qt or WebRTC, so it is unit-tested on its own (gui/tests/nodetests.cpp).

#ifndef CHIAKI_NODEPROTOCOL_H
#define CHIAKI_NODEPROTOCOL_H

#include <chiaki/controller.h>

#include <cstddef>
#include <cstdint>
#include <functional>
#include <map>
#include <optional>
#include <string>
#include <vector>

namespace node {

/** `https://host`, `host`, `ws://host:8080` → the signaling URL (`wss://host/signal`). Empty if invalid. */
std::string SignalUrl(const std::string &node_address);

// DataChannel `input`, binary v2 (72 bytes): v1 of TS-03 plus the orientation quaternion.
constexpr size_t kInputV2Size = 72;
void EncodeInputV2(uint16_t seq, const ChiakiControllerState &state, uint8_t out[kInputV2Size]);

// DataChannel `audio`: 8-byte header (version, reserved, seq u16 LE, ts u32 LE) + payload.
// Version 1: an Opus packet. Version 2: raw PS5 haptics PCM (s16le stereo, 3 kHz).
constexpr uint8_t kAudioOpus = 1;
constexpr uint8_t kAudioHaptics = 2;
// Sent once on `audio`: audio and haptics over the channel, DualSense events on `control`.
constexpr uint8_t kNativeOptIn = 2;
struct AudioFrame
{
	uint8_t version;
	uint16_t seq;
	uint32_t ts;
	const uint8_t *data;
	size_t size;
};
std::optional<AudioFrame> ParseAudioFrame(const uint8_t *buf, size_t size);
/** True if `a` comes after `b` (u16 wrap-around). */
inline bool SeqNewer(uint16_t a, uint16_t b) { return static_cast<int16_t>(static_cast<uint16_t>(a - b)) > 0; }

// RTCP feedback to the bridge (RFC 4585): picture loss and generic NACK.
std::vector<uint8_t> BuildPli(uint32_t sender_ssrc, uint32_t media_ssrc);
std::vector<uint8_t> BuildNack(uint32_t sender_ssrc, uint32_t media_ssrc, const std::vector<uint16_t> &seqs);

struct RtpPacket
{
	uint16_t seq;
	uint32_t ts;
	uint32_t ssrc;
	uint8_t pt;
	bool marker;
	std::vector<uint8_t> payload;
};
std::optional<RtpPacket> ParseRtp(const uint8_t *buf, size_t size);

/**
 * Turns the bridge's H.264 RTP packets back into Annex-B access units for chiaki's decoder.
 * Packets are reordered by sequence; a missing one is asked again (NACK, the bridge resends
 * it). If it is still missing after kGiveUpMs, the frame is dropped, a keyframe is asked (PLI)
 * and frames are held back until it arrives, as chiaki does with an unrecoverable frame.
 */
class H264Assembler
{
public:
	static constexpr int64_t kReorderMs = 5; // a packet out of order is not lost yet
	static constexpr int64_t kNackRetryMs = 25;
	static constexpr int kNackMaxTries = 3;
	static constexpr int64_t kGiveUpMs = 90;

	struct Callbacks
	{
		/** frames_lost: frames dropped since the previous one delivered. */
		std::function<void(std::vector<uint8_t> &&annexb, int32_t frames_lost)> on_frame;
		std::function<void(const std::vector<uint16_t> &seqs)> on_nack;
		std::function<void()> on_keyframe_request;
	};

	explicit H264Assembler(Callbacks cb) : cb(std::move(cb)) {}
	void Push(const RtpPacket &p, int64_t now_ms);
	/** Timers: NACK retries and giving up on a gap, also when no packet comes. */
	void Poll(int64_t now_ms);

	uint64_t FramesDelivered() const { return delivered; }
	uint64_t FramesDropped() const { return dropped; }
	uint64_t Nacks() const { return nacks_sent; }

	static bool IsKeyframe(const std::vector<uint8_t> &annexb);
	/** One packet's payload appended as Annex-B (single NAL, STAP-A, FU-A). */
	static bool AppendPayload(const std::vector<uint8_t> &payload, std::vector<uint8_t> &out);

private:
	struct Missing
	{
		int64_t first_seen_ms;
		int64_t last_nack_ms;
		int tries;
	};
	Callbacks cb;
	std::map<uint64_t, RtpPacket> buf; // by extended sequence number
	bool started = false;
	uint64_t next = 0;    // first packet of the next frame
	uint64_t highest = 0;
	bool resync = false;  // gave up without a frame end in sight: wait for a marker
	bool need_key = true; // nothing decodable until a keyframe
	int64_t gap_since = -1;
	int32_t lost_pending = 0;
	std::map<uint64_t, Missing> missing;
	uint64_t delivered = 0, dropped = 0, nacks_sent = 0;

	uint64_t Extend(uint16_t seq) const;
	void Drain(int64_t now_ms);
	void GiveUp();
	void Nack(int64_t now_ms);
};

} // namespace node

#endif
