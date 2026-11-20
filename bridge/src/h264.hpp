// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#pragma once

#include <cstddef>
#include <cstdint>
#include <optional>
#include <string>
#include <vector>

namespace bridge::h264 {

struct Nal
{
	const uint8_t *data; // without start code
	size_t size;
	uint8_t Type() const { return size ? (data[0] & 0x1f) : 0; }
};

constexpr uint8_t NAL_IDR = 5;
constexpr uint8_t NAL_SPS = 7;
constexpr uint8_t NAL_PPS = 8;

// Splits an Annex-B buffer into NAL units.
std::vector<Nal> SplitAnnexB(const uint8_t *buf, size_t size);

// "profile-level-id" (6 hex digits) from an SPS NAL (TS-03 risk: validate in the spike).
std::optional<std::string> ProfileLevelId(const Nal &sps);

// Keeps the last SPS/PPS and prepends them to IDR frames that lack them, since some
// browsers need parameter sets before every keyframe (TS-03 risk).
class ParameterSetCache
{
public:
	// Returns the frame to send (possibly with SPS/PPS prepended). Sets *keyframe.
	std::vector<uint8_t> Process(const uint8_t *buf, size_t size, bool *keyframe);
	const std::optional<std::string> &ProfileLevel() const { return profile_level; }

private:
	std::vector<uint8_t> sps, pps;
	std::optional<std::string> profile_level;
};

} // namespace bridge::h264
