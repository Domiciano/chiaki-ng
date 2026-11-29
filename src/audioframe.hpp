// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Audio over the `audio` DataChannel (TS-03, TS-13): one Opus packet per message, played by the
// browser's own buffer with chiaki's rule instead of WebRTC's jitter buffer.
//
//   0  u8   version: 1 audio (Opus), 2 haptics (native clients: raw PS5 haptics PCM, s16le stereo 3 kHz)
//   1  u8   reserved (0)
//   2  u16  sequence, little-endian, wraps
//   4  u32  timestamp in samples per channel at 48 kHz, little-endian
//   8  ...  Opus packet as sent by the console

#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

namespace bridge {

constexpr uint8_t kAudioDcVersion = 1;
constexpr size_t kAudioDcHeader = 8;
// The browser sends this single byte on the `audio` channel to ask for audio over it.
constexpr uint8_t kAudioDcOptIn = 1;
// A native client (chiaki-ng's node transport, TS-18) sends this instead: audio over the channel,
// plus the console's raw haptics (version 2 frames) and DualSense events on `control`.
constexpr uint8_t kNativeOptIn = 2;
constexpr uint8_t kHapticsDcVersion = 2;

inline std::vector<uint8_t> EncodeAudioDcFrame(uint16_t seq, uint32_t ts, const uint8_t *opus, size_t size, uint8_t version = kAudioDcVersion)
{
	std::vector<uint8_t> out(kAudioDcHeader + size);
	out[0] = version;
	out[1] = 0;
	out[2] = static_cast<uint8_t>(seq);
	out[3] = static_cast<uint8_t>(seq >> 8);
	for(int i = 0; i < 4; i++)
		out[4 + i] = static_cast<uint8_t>(ts >> (8 * i));
	for(size_t i = 0; i < size; i++)
		out[kAudioDcHeader + i] = opus[i];
	return out;
}

} // namespace bridge
