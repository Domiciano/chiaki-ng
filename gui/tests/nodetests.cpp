// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Unit tests of the node transport's wire formats (TS-18). Run: build/gui/chiaki-node-tests

#include "nodeprotocol.h"

#include <algorithm>
#include <cstdio>
#include <cstring>

static int g_checks = 0, g_failed = 0;
#define CHECK(cond) do { g_checks++; if(!(cond)) { g_failed++; std::fprintf(stderr, "  FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond); } } while(0)

using namespace node;

static void TestSignalUrl()
{
	CHECK(SignalUrl("https://domi.tailbd1455.ts.net") == "wss://domi.tailbd1455.ts.net/signal");
	CHECK(SignalUrl("  domi.tailbd1455.ts.net/ ") == "wss://domi.tailbd1455.ts.net/signal");
	CHECK(SignalUrl("http://100.75.89.61:8080") == "ws://100.75.89.61:8080/signal");
	CHECK(SignalUrl("HTTPS://Host/signal") == "wss://Host/signal");
	CHECK(SignalUrl("") == "");
	CHECK(SignalUrl("https://") == "");
	CHECK(SignalUrl("a b") == "");
}

static float F32At(const uint8_t *p)
{
	uint32_t v = uint32_t(p[0]) | (uint32_t(p[1]) << 8) | (uint32_t(p[2]) << 16) | (uint32_t(p[3]) << 24);
	float f;
	std::memcpy(&f, &v, sizeof(f));
	return f;
}

static void TestInputV2()
{
	ChiakiControllerState s;
	chiaki_controller_state_set_idle(&s);
	s.buttons = CHIAKI_CONTROLLER_BUTTON_CROSS | CHIAKI_CONTROLLER_BUTTON_R1;
	s.l2_state = 0x80;
	s.left_x = -32768;
	s.right_y = 1234;
	s.gyro_x = 0.5f;
	s.orient_w = 0.75f;
	uint8_t b[kInputV2Size];
	EncodeInputV2(0x0102, s, b);
	CHECK(b[0] == 2 && b[1] == 0);
	CHECK(b[2] == 0x02 && b[3] == 0x01);
	uint32_t buttons = uint32_t(b[4]) | (uint32_t(b[5]) << 8) | (uint32_t(b[6]) << 16) | (uint32_t(b[7]) << 24);
	CHECK(buttons == s.buttons);
	CHECK(b[8] == 0x80);
	CHECK(b[10] == 0x00 && b[11] == 0x80);
	CHECK(int16_t(b[16] | (b[17] << 8)) == 1234);
	CHECK(F32At(b + 20) == 0.5f);
	CHECK(F32At(b + 36) == s.accel_y);
	CHECK(F32At(b + 68) == 0.75f);
	CHECK(int8_t(b[44]) == s.touches[0].id);
}

static void TestAudioFrame()
{
	const uint8_t f[] = {2, 0, 0x34, 0x12, 1, 0, 0, 0, 0xaa, 0xbb};
	auto a = ParseAudioFrame(f, sizeof(f));
	CHECK(a && a->version == kAudioHaptics && a->seq == 0x1234 && a->ts == 1 && a->size == 2 && a->data[0] == 0xaa);
	const uint8_t bad[] = {3, 0, 0, 0, 0, 0, 0, 0};
	CHECK(!ParseAudioFrame(bad, sizeof(bad)));
	CHECK(!ParseAudioFrame(f, 7));
	CHECK(SeqNewer(1, 0) && SeqNewer(0, 65535) && !SeqNewer(0, 1) && !SeqNewer(5, 5));
}

static void TestRtcp()
{
	auto pli = BuildPli(0x11223344, 0xaabbccdd);
	CHECK(pli.size() == 12 && pli[0] == 0x81 && pli[1] == 206 && pli[3] == 2 && pli[4] == 0x11 && pli[11] == 0xdd);
	auto nack = BuildNack(1, 2, {100, 101, 103, 200, 65535, 0});
	// FCIs: 65535 (+1 → 0), 100 (+1, +3), 200
	CHECK(nack[1] == 205);
	CHECK(nack.size() == 12 + 3 * 4);
	CHECK(nack[3] == 5);
	CHECK(nack[12] == 0xff && nack[13] == 0xff && nack[14] == 0x00 && nack[15] == 0x01);
	CHECK(nack[16] == 0 && nack[17] == 100 && nack[18] == 0 && nack[19] == 0x05);
	CHECK(nack[20] == 0 && nack[21] == 200);
}

// Packetizes an Annex-B frame like the bridge: one NAL per packet, FU-A above `mtu`.
static std::vector<RtpPacket> Packetize(const std::vector<std::vector<uint8_t>> &nals, uint16_t &seq, uint32_t ts, size_t mtu = 10)
{
	std::vector<RtpPacket> out;
	for(auto &nal : nals)
	{
		if(nal.size() <= mtu)
		{
			out.push_back({seq++, ts, 7, 96, false, nal});
			continue;
		}
		size_t pos = 1;
		while(pos < nal.size())
		{
			size_t n = std::min(mtu - 2, nal.size() - pos);
			RtpPacket p{seq++, ts, 7, 96, false, {}};
			p.payload.push_back(uint8_t((nal[0] & 0xe0) | 28));
			uint8_t h = nal[0] & 0x1f;
			if(pos == 1)
				h |= 0x80;
			if(pos + n == nal.size())
				h |= 0x40;
			p.payload.push_back(h);
			p.payload.insert(p.payload.end(), nal.begin() + pos, nal.begin() + pos + n);
			out.push_back(p);
			pos += n;
		}
	}
	out.back().marker = true;
	return out;
}

static std::vector<uint8_t> AnnexB(const std::vector<std::vector<uint8_t>> &nals)
{
	std::vector<uint8_t> a;
	for(auto &n : nals)
	{
		a.insert(a.end(), {0, 0, 0, 1});
		a.insert(a.end(), n.begin(), n.end());
	}
	return a;
}

struct Sink
{
	std::vector<std::vector<uint8_t>> frames;
	std::vector<int32_t> lost;
	std::vector<uint16_t> nacked;
	int plis = 0;
	H264Assembler::Callbacks cb()
	{
		return {
			[this](std::vector<uint8_t> &&f, int32_t l) { frames.push_back(f); lost.push_back(l); },
			[this](const std::vector<uint16_t> &s) { nacked.insert(nacked.end(), s.begin(), s.end()); },
			[this]() { plis++; },
		};
	}
};

static void TestAssembler()
{
	const std::vector<std::vector<uint8_t>> key = {{0x67, 1, 2}, {0x68, 3}, {0x65, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20}};
	const std::vector<std::vector<uint8_t>> delta = {{0x41, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25}};
	{
		// In order, with the sequence wrapping; a P-frame before any keyframe is held back.
		Sink s;
		H264Assembler a(s.cb());
		uint16_t seq = 65530;
		for(auto &p : Packetize(delta, seq, 1))
			a.Push(p, 0);
		for(auto &p : Packetize(key, seq, 2))
			a.Push(p, 0);
		for(auto &p : Packetize(delta, seq, 3))
			a.Push(p, 0);
		CHECK(s.frames.size() == 2);
		CHECK(s.frames.size() == 2 && s.frames[0] == AnnexB(key) && s.frames[1] == AnnexB(delta));
		CHECK(s.plis == 0);
	}
	{
		// Reordered packets and one lost packet that the resend recovers.
		Sink s;
		H264Assembler a(s.cb());
		uint16_t seq = 10;
		auto k = Packetize(key, seq, 1);
		auto d = Packetize(delta, seq, 2);
		for(auto &p : k)
			a.Push(p, 0);
		RtpPacket lost = d[1];
		std::swap(d[0], d[2]);
		for(auto &p : d)
			if(p.seq != lost.seq)
				a.Push(p, 5);
		CHECK(s.frames.size() == 1);
		CHECK(s.nacked.empty()); // within the reorder wait
		a.Poll(12);
		CHECK(s.nacked.size() == 1 && s.nacked[0] == lost.seq);
		a.Push(lost, 20);
		CHECK(s.frames.size() == 2 && s.frames[1] == AnnexB(delta) && s.lost[1] == 0);
	}
	{
		// A packet that never comes: NACK retries, then give up, PLI and wait for a keyframe.
		Sink s;
		H264Assembler a(s.cb());
		uint16_t seq = 500;
		for(auto &p : Packetize(key, seq, 1))
			a.Push(p, 0);
		auto d = Packetize(delta, seq, 2);
		for(size_t i = 0; i < d.size(); i++)
			if(i != 1)
				a.Push(d[i], 10);
		a.Poll(40);
		a.Poll(70);
		CHECK(s.nacked.size() == 2);
		a.Poll(10 + H264Assembler::kGiveUpMs);
		CHECK(s.nacked.size() == 3);
		CHECK(s.plis == 1);
		for(auto &p : Packetize(delta, seq, 3)) // still no keyframe: held back
			a.Push(p, 120);
		CHECK(s.frames.size() == 1);
		for(auto &p : Packetize(key, seq, 4))
			a.Push(p, 130);
		CHECK(s.frames.size() == 2 && s.frames[1] == AnnexB(key) && s.lost[1] == 1);
		CHECK(a.FramesDropped() == 2);
	}
	{
		// Giving up with no frame end yet: resync at the next marker.
		Sink s;
		H264Assembler a(s.cb());
		uint16_t seq = 0;
		for(auto &p : Packetize(key, seq, 1))
			a.Push(p, 0);
		auto d = Packetize(delta, seq, 2);
		a.Push(d[0], 1);
		a.Push(d[2], 1); // d[1] missing, d[2] is not the last
		a.Poll(200);
		CHECK(s.plis == 1);
		for(size_t i = 3; i < d.size(); i++)
			a.Push(d[i], 201); // the rest of the broken frame, ending with its marker
		for(auto &p : Packetize(key, seq, 3))
			a.Push(p, 210);
		CHECK(s.frames.size() == 2 && s.frames[1] == AnnexB(key));
	}
	{
		// STAP-A
		std::vector<uint8_t> out;
		CHECK(H264Assembler::AppendPayload({24, 0, 2, 0x67, 1, 0, 1, 0x68}, out));
		CHECK(out == AnnexB({{0x67, 1}, {0x68}}));
		CHECK(H264Assembler::IsKeyframe(out));
		CHECK(!H264Assembler::IsKeyframe(AnnexB(delta)));
	}
	{
		auto p = ParseRtp(std::vector<uint8_t>({0x80, 0xe0, 0x12, 0x34, 0, 0, 0, 9, 0, 0, 0, 7, 0x41, 1}).data(), 14);
		CHECK(p && p->marker && p->pt == 96 && p->seq == 0x1234 && p->ts == 9 && p->ssrc == 7 && p->payload.size() == 2);
		uint8_t rtcp[] = {0x80, 200, 0, 6, 0, 0, 0, 1, 0, 0, 0, 0};
		CHECK(!ParseRtp(rtcp, sizeof(rtcp)));
	}
}

int main()
{
	struct { const char *name; void (*fn)(); } tests[] = {
		{"signal_url", TestSignalUrl},
		{"input_v2", TestInputV2},
		{"audio_frame", TestAudioFrame},
		{"rtcp", TestRtcp},
		{"assembler", TestAssembler},
	};
	for(auto &t : tests)
	{
		int before = g_failed;
		t.fn();
		std::printf("%-12s %s\n", t.name, g_failed == before ? "ok" : "FAILED");
	}
	std::printf("%d checks, %d failed\n", g_checks, g_failed);
	return g_failed ? 1 : 0;
}
