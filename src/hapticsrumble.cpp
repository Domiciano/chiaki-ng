// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#include "hapticsrumble.hpp"

#include <algorithm>
#include <cstdlib>
#include <cstring>

namespace bridge {

std::optional<RumbleLevel> HapticsRumble::Push(const uint8_t *buf, size_t size)
{
	const size_t frame = 2 * sizeof(int16_t);
	if(!buf || size < frame || size % frame != 0)
		return std::nullopt;
	const size_t count = size / frame;
	uint64_t l = 0, r = 0;
	for(size_t i = 0; i < count; i++)
	{
		int16_t a, b;
		std::memcpy(&a, buf + i * frame, sizeof(a));
		std::memcpy(&b, buf + i * frame + sizeof(a), sizeof(b));
		l += static_cast<uint32_t>(std::abs(static_cast<int>(a))) * 2;
		r += static_cast<uint32_t>(std::abs(static_cast<int>(b))) * 2;
	}
	uint32_t pl = static_cast<uint32_t>(l / count), pr = static_cast<uint32_t>(r / count);
	sum_left += pl > kMinStrength ? pl : 0;
	sum_right += pr > kMinStrength ? pr : 0;
	if(++packets < kPacketsPerLevel)
		return std::nullopt;

	// Desktop strength is on a 0..65535 scale; rumble messages are 0..255.
	auto level = [this](uint32_t sum) {
		float v = static_cast<float>(sum / kPacketsPerLevel) * multiplier / 256.0f;
		uint32_t q = static_cast<uint32_t>(std::min(255.0f, v));
		return static_cast<uint8_t>(q == 0 && v > 0.0f ? 1 : q);
	};
	RumbleLevel now{level(sum_left), level(sum_right)};
	sum_left = sum_right = 0;
	packets = 0;
	if(now == last)
		return std::nullopt;
	last = now;
	return now;
}

} // namespace bridge
