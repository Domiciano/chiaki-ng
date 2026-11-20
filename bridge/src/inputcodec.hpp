// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#pragma once

#include <chiaki/controller.h>

#include <cstddef>
#include <cstdint>
#include <optional>

namespace bridge {

// DataChannel `input` message, binary v1, 56 bytes little-endian (TS-03).
constexpr size_t INPUT_V1_SIZE = 56;
constexpr uint8_t INPUT_V1_VERSION = 1;

struct InputMessage
{
	uint16_t seq;
	ChiakiControllerState state;
};

std::optional<InputMessage> DecodeInputV1(const uint8_t *buf, size_t size);
void EncodeInputV1(uint16_t seq, const ChiakiControllerState &state, uint8_t out[INPUT_V1_SIZE]);

// Drops stale messages of the unreliable, unordered channel, with u16 wrap-around.
class InputSequencer
{
public:
	bool Accept(uint16_t seq);
	void Reset() { has_last = false; }

private:
	bool has_last = false;
	uint16_t last = 0;
};

} // namespace bridge
