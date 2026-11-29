// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#include "inputcodec.hpp"

#include <cstring>

namespace bridge {

static uint16_t U16(const uint8_t *p) { return uint16_t(p[0] | (p[1] << 8)); }
static uint32_t U32(const uint8_t *p) { return uint32_t(p[0]) | (uint32_t(p[1]) << 8) | (uint32_t(p[2]) << 16) | (uint32_t(p[3]) << 24); }
static int16_t I16(const uint8_t *p) { return static_cast<int16_t>(U16(p)); }
static float F32(const uint8_t *p)
{
	uint32_t v = U32(p);
	float f;
	std::memcpy(&f, &v, sizeof(f));
	return f;
}

static void PutU16(uint8_t *p, uint16_t v) { p[0] = uint8_t(v); p[1] = uint8_t(v >> 8); }
static void PutU32(uint8_t *p, uint32_t v) { for(int i = 0; i < 4; i++) p[i] = uint8_t(v >> (8 * i)); }
static void PutF32(uint8_t *p, float f)
{
	uint32_t v;
	std::memcpy(&v, &f, sizeof(v));
	PutU32(p, v);
}

std::optional<InputMessage> DecodeInputV1(const uint8_t *buf, size_t size)
{
	if(size != INPUT_V1_SIZE || buf[0] != INPUT_V1_VERSION)
		return std::nullopt;
	InputMessage m;
	m.seq = U16(buf + 2);
	chiaki_controller_state_set_idle(&m.state);
	m.state.buttons = U32(buf + 4);
	m.state.l2_state = buf[8];
	m.state.r2_state = buf[9];
	m.state.left_x = I16(buf + 10);
	m.state.left_y = I16(buf + 12);
	m.state.right_x = I16(buf + 14);
	m.state.right_y = I16(buf + 16);
	// Motion is all-zero until v0.3.0: keep chiaki's idle values then (accel_y = 1 g),
	// otherwise the console would see a controller in free fall.
	bool has_motion = false;
	for(size_t off = 20; off < 44; off++)
		has_motion |= buf[off] != 0;
	if(has_motion)
	{
		m.state.gyro_x = F32(buf + 20);
		m.state.gyro_y = F32(buf + 24);
		m.state.gyro_z = F32(buf + 28);
		m.state.accel_x = F32(buf + 32);
		m.state.accel_y = F32(buf + 36);
		m.state.accel_z = F32(buf + 40);
	}
	for(int i = 0; i < CHIAKI_CONTROLLER_TOUCHES_MAX && i < 2; i++)
	{
		const uint8_t *t = buf + 44 + 6 * i;
		m.state.touches[i].id = static_cast<int8_t>(t[0]);
		m.state.touches[i].x = U16(t + 1);
		m.state.touches[i].y = U16(t + 3);
	}
	return m;
}

void EncodeInputV1(uint16_t seq, const ChiakiControllerState &s, uint8_t out[INPUT_V1_SIZE])
{
	std::memset(out, 0, INPUT_V1_SIZE);
	out[0] = INPUT_V1_VERSION;
	PutU16(out + 2, seq);
	PutU32(out + 4, s.buttons);
	out[8] = s.l2_state;
	out[9] = s.r2_state;
	PutU16(out + 10, uint16_t(s.left_x));
	PutU16(out + 12, uint16_t(s.left_y));
	PutU16(out + 14, uint16_t(s.right_x));
	PutU16(out + 16, uint16_t(s.right_y));
	PutF32(out + 20, s.gyro_x);
	PutF32(out + 24, s.gyro_y);
	PutF32(out + 28, s.gyro_z);
	PutF32(out + 32, s.accel_x);
	PutF32(out + 36, s.accel_y);
	PutF32(out + 40, s.accel_z);
	for(int i = 0; i < CHIAKI_CONTROLLER_TOUCHES_MAX && i < 2; i++)
	{
		uint8_t *t = out + 44 + 6 * i;
		t[0] = uint8_t(s.touches[i].id);
		PutU16(t + 1, s.touches[i].x);
		PutU16(t + 3, s.touches[i].y);
	}
}

std::optional<InputMessage> DecodeInput(const uint8_t *buf, size_t size)
{
	if(size == INPUT_V2_SIZE && buf[0] == INPUT_V2_VERSION)
	{
		uint8_t v1[INPUT_V1_SIZE];
		std::memcpy(v1, buf, INPUT_V1_SIZE);
		v1[0] = INPUT_V1_VERSION;
		auto m = DecodeInputV1(v1, INPUT_V1_SIZE);
		if(!m)
			return m;
		// A native client always sends its real motion values, idle ones included.
		m->state.gyro_x = F32(buf + 20);
		m->state.gyro_y = F32(buf + 24);
		m->state.gyro_z = F32(buf + 28);
		m->state.accel_x = F32(buf + 32);
		m->state.accel_y = F32(buf + 36);
		m->state.accel_z = F32(buf + 40);
		m->state.orient_x = F32(buf + 56);
		m->state.orient_y = F32(buf + 60);
		m->state.orient_z = F32(buf + 64);
		m->state.orient_w = F32(buf + 68);
		return m;
	}
	return DecodeInputV1(buf, size);
}

void EncodeInputV2(uint16_t seq, const ChiakiControllerState &s, uint8_t out[INPUT_V2_SIZE])
{
	std::memset(out, 0, INPUT_V2_SIZE);
	EncodeInputV1(seq, s, out);
	out[0] = INPUT_V2_VERSION;
	PutF32(out + 56, s.orient_x);
	PutF32(out + 60, s.orient_y);
	PutF32(out + 64, s.orient_z);
	PutF32(out + 68, s.orient_w);
}

bool InputSequencer::Accept(uint16_t seq)
{
	if(has_last && static_cast<int16_t>(static_cast<uint16_t>(seq - last)) <= 0)
		return false;
	has_last = true;
	last = seq;
	return true;
}

} // namespace bridge
