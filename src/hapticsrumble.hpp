// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#pragma once

#include <cstddef>
#include <cstdint>
#include <optional>

namespace bridge {

struct RumbleLevel
{
	uint8_t left = 0, right = 0;
	bool operator==(const RumbleLevel &o) const { return left == o.left && right == o.right; }
	bool operator!=(const RumbleLevel &o) const { return !(*this == o); }
};

// PS5 games send DualSense vibration as haptic audio (stereo int16 PCM through the
// haptics_sink), not as CHIAKI_EVENT_RUMBLE. Like StreamSession::PushHapticsFrame of the
// desktop client, this turns its energy into rumble levels (TS-05 "Vibración de los juegos de PS5").
class HapticsRumble
{
public:
	static constexpr int kPacketsPerLevel = 3; // ~30 ms per level
	static constexpr uint32_t kMinStrength = 100; // HAPTIC_RUMBLE_MIN_STRENGTH of the desktop

	// Scale requested by the console (CHIAKI_EVENT_HAPTIC_INTENSITY): 0, 0.33, 0.5 or 1.
	void SetMultiplier(float m) { multiplier = m; }

	// Feeds one haptics packet. Returns a level to send when it differs from the last one sent.
	std::optional<RumbleLevel> Push(const uint8_t *buf, size_t size);

private:
	float multiplier = 1.0f;
	uint32_t sum_left = 0, sum_right = 0;
	int packets = 0;
	RumbleLevel last;
};

} // namespace bridge
