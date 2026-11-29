// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL

#include "nodeprotocol.h"

#include <algorithm>
#include <cctype>
#include <cstring>

namespace node {

std::string SignalUrl(const std::string &node_address)
{
	std::string s = node_address;
	while(!s.empty() && std::isspace(static_cast<unsigned char>(s.front())))
		s.erase(s.begin());
	while(!s.empty() && std::isspace(static_cast<unsigned char>(s.back())))
		s.pop_back();
	if(s.empty())
		return {};
	std::string scheme = "wss://";
	auto take = [&s](const char *prefix) {
		size_t n = std::strlen(prefix);
		if(s.size() >= n && std::equal(prefix, prefix + n, s.begin(), [](char a, char b) { return a == std::tolower(static_cast<unsigned char>(b)); }))
		{
			s.erase(0, n);
			return true;
		}
		return false;
	};
	if(take("https://") || take("wss://"))
		scheme = "wss://";
	else if(take("http://") || take("ws://"))
		scheme = "ws://";
	while(!s.empty() && s.back() == '/')
		s.pop_back();
	if(s.empty() || s.front() == '/')
		return {};
	for(char c : s)
		if(std::isspace(static_cast<unsigned char>(c)))
			return {};
	const std::string suffix = "/signal";
	if(s.size() < suffix.size() || s.compare(s.size() - suffix.size(), suffix.size(), suffix) != 0)
		s += suffix;
	return scheme + s;
}

static void PutU16(uint8_t *p, uint16_t v) { p[0] = uint8_t(v); p[1] = uint8_t(v >> 8); }
static void PutU32(uint8_t *p, uint32_t v) { for(int i = 0; i < 4; i++) p[i] = uint8_t(v >> (8 * i)); }
static void PutF32(uint8_t *p, float f)
{
	uint32_t v;
	std::memcpy(&v, &f, sizeof(v));
	PutU32(p, v);
}
static void PutBe32(std::vector<uint8_t> &out, uint32_t v)
{
	for(int i = 3; i >= 0; i--)
		out.push_back(uint8_t(v >> (8 * i)));
}

void EncodeInputV2(uint16_t seq, const ChiakiControllerState &s, uint8_t out[kInputV2Size])
{
	std::memset(out, 0, kInputV2Size);
	out[0] = 2;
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
	PutF32(out + 56, s.orient_x);
	PutF32(out + 60, s.orient_y);
	PutF32(out + 64, s.orient_z);
	PutF32(out + 68, s.orient_w);
}

std::optional<AudioFrame> ParseAudioFrame(const uint8_t *buf, size_t size)
{
	if(size < 8 || (buf[0] != kAudioOpus && buf[0] != kAudioHaptics))
		return std::nullopt;
	AudioFrame f;
	f.version = buf[0];
	f.seq = uint16_t(buf[2] | (buf[3] << 8));
	f.ts = uint32_t(buf[4]) | (uint32_t(buf[5]) << 8) | (uint32_t(buf[6]) << 16) | (uint32_t(buf[7]) << 24);
	f.data = buf + 8;
	f.size = size - 8;
	return f;
}

std::vector<uint8_t> BuildPli(uint32_t sender_ssrc, uint32_t media_ssrc)
{
	std::vector<uint8_t> out = {0x81, 206, 0, 2};
	PutBe32(out, sender_ssrc);
	PutBe32(out, media_ssrc);
	return out;
}

std::vector<uint8_t> BuildNack(uint32_t sender_ssrc, uint32_t media_ssrc, const std::vector<uint16_t> &seqs_in)
{
	std::vector<uint16_t> seqs = seqs_in;
	std::sort(seqs.begin(), seqs.end(), [](uint16_t a, uint16_t b) { return SeqNewer(b, a); });
	seqs.erase(std::unique(seqs.begin(), seqs.end()), seqs.end());
	std::vector<std::pair<uint16_t, uint16_t>> fci;
	for(uint16_t s : seqs)
	{
		if(!fci.empty())
		{
			uint16_t d = uint16_t(s - fci.back().first);
			if(d >= 1 && d <= 16)
			{
				fci.back().second |= uint16_t(1u << (d - 1));
				continue;
			}
		}
		fci.push_back({s, 0});
	}
	std::vector<uint8_t> out = {0x81, 205};
	uint16_t len = uint16_t(2 + fci.size());
	out.push_back(uint8_t(len >> 8));
	out.push_back(uint8_t(len));
	PutBe32(out, sender_ssrc);
	PutBe32(out, media_ssrc);
	for(auto &f : fci)
	{
		out.push_back(uint8_t(f.first >> 8));
		out.push_back(uint8_t(f.first));
		out.push_back(uint8_t(f.second >> 8));
		out.push_back(uint8_t(f.second));
	}
	return out;
}

std::optional<RtpPacket> ParseRtp(const uint8_t *b, size_t n)
{
	if(n < 12 || (b[0] >> 6) != 2)
		return std::nullopt;
	uint8_t pt = b[1] & 0x7f;
	if(pt >= 72 && pt <= 76) // RTCP (200..204) on the same port
		return std::nullopt;
	size_t off = 12 + 4 * size_t(b[0] & 0x0f);
	if(b[0] & 0x10)
	{
		if(off + 4 > n)
			return std::nullopt;
		off += 4 + 4 * size_t((b[off + 2] << 8) | b[off + 3]);
	}
	size_t end = n;
	if(b[0] & 0x20)
	{
		uint8_t pad = b[n - 1];
		if(pad > end)
			return std::nullopt;
		end -= pad;
	}
	if(off > end)
		return std::nullopt;
	RtpPacket p;
	p.marker = (b[1] & 0x80) != 0;
	p.pt = pt;
	p.seq = uint16_t((b[2] << 8) | b[3]);
	p.ts = (uint32_t(b[4]) << 24) | (uint32_t(b[5]) << 16) | (uint32_t(b[6]) << 8) | b[7];
	p.ssrc = (uint32_t(b[8]) << 24) | (uint32_t(b[9]) << 16) | (uint32_t(b[10]) << 8) | b[11];
	p.payload.assign(b + off, b + end);
	return p;
}

static void StartCode(std::vector<uint8_t> &out)
{
	static const uint8_t sc[] = {0, 0, 0, 1};
	out.insert(out.end(), sc, sc + 4);
}

bool H264Assembler::AppendPayload(const std::vector<uint8_t> &p, std::vector<uint8_t> &out)
{
	if(p.empty())
		return false;
	uint8_t type = p[0] & 0x1f;
	if(type >= 1 && type <= 23)
	{
		StartCode(out);
		out.insert(out.end(), p.begin(), p.end());
		return true;
	}
	if(type == 24) // STAP-A
	{
		size_t i = 1;
		bool any = false;
		while(i + 2 <= p.size())
		{
			size_t sz = (size_t(p[i]) << 8) | p[i + 1];
			i += 2;
			if(sz == 0 || i + sz > p.size())
				return false;
			StartCode(out);
			out.insert(out.end(), p.begin() + i, p.begin() + i + sz);
			i += sz;
			any = true;
		}
		return any;
	}
	if(type == 28) // FU-A
	{
		if(p.size() < 2)
			return false;
		if(p[1] & 0x80)
		{
			StartCode(out);
			out.push_back(uint8_t((p[0] & 0xe0) | (p[1] & 0x1f)));
		}
		else if(out.empty())
			return false; // a fragment whose start is not in this frame
		out.insert(out.end(), p.begin() + 2, p.end());
		return true;
	}
	return false;
}

bool H264Assembler::IsKeyframe(const std::vector<uint8_t> &a)
{
	for(size_t i = 0; i + 3 < a.size(); i++)
	{
		if(a[i] == 0 && a[i + 1] == 0 && a[i + 2] == 1)
		{
			uint8_t t = a[i + 3] & 0x1f;
			if(t == 5 || t == 7)
				return true;
			i += 2;
		}
	}
	return false;
}

uint64_t H264Assembler::Extend(uint16_t seq) const
{
	uint64_t e = (highest & ~uint64_t(0xffff)) | seq;
	if(e + 0x8000 < highest)
		e += 0x10000;
	else if(e > highest + 0x8000 && e >= 0x10000)
		e -= 0x10000;
	return e;
}

void H264Assembler::Push(const RtpPacket &p, int64_t now_ms)
{
	uint64_t e;
	if(!started)
	{
		// Offset so that sequence numbers just before the first one still fit.
		e = (uint64_t(1) << 20) + p.seq;
		started = true;
		next = e;
		highest = e;
	}
	else
		e = Extend(p.seq);
	if(resync)
	{
		// Gave up in the middle of a frame: everything up to the next frame end is useless.
		if(e < next)
			return;
		if(e > highest)
			highest = e;
		if(p.marker)
		{
			next = e + 1;
			resync = false;
		}
		return;
	}
	if(e < next || buf.count(e))
		return; // late or duplicate
	buf.emplace(e, p);
	if(e > highest)
		highest = e;
	missing.erase(e);
	Drain(now_ms);
}

void H264Assembler::Poll(int64_t now_ms)
{
	if(started && !resync)
		Drain(now_ms);
}

void H264Assembler::GiveUp()
{
	lost_pending++;
	dropped++;
	need_key = true;
	if(cb.on_keyframe_request)
		cb.on_keyframe_request();
	auto m = std::find_if(buf.lower_bound(next), buf.end(), [](const auto &kv) { return kv.second.marker; });
	if(m != buf.end())
	{
		next = m->first + 1;
		buf.erase(buf.begin(), std::next(m));
	}
	else
	{
		buf.clear();
		next = highest + 1;
		resync = true;
	}
	missing.erase(missing.begin(), missing.lower_bound(next));
	gap_since = -1;
}

void H264Assembler::Nack(int64_t now_ms)
{
	std::vector<uint16_t> seqs;
	for(auto &kv : missing)
	{
		const Missing &m = kv.second;
		if(m.tries >= kNackMaxTries)
			continue;
		if(m.tries == 0 ? now_ms - m.first_seen_ms < kReorderMs : now_ms - m.last_nack_ms < kNackRetryMs)
			continue;
		kv.second.tries++;
		kv.second.last_nack_ms = now_ms;
		seqs.push_back(uint16_t(kv.first));
	}
	if(!seqs.empty() && cb.on_nack)
	{
		nacks_sent += seqs.size();
		cb.on_nack(seqs);
	}
}

void H264Assembler::Drain(int64_t now_ms)
{
	for(;;)
	{
		missing.erase(missing.begin(), missing.lower_bound(next));
		uint64_t e = next;
		bool complete = false;
		for(auto it = buf.find(e); it != buf.end() && it->first == e; ++it, ++e)
		{
			if(it->second.marker)
			{
				complete = true;
				break;
			}
		}
		if(complete)
		{
			std::vector<uint8_t> frame;
			bool ok = true;
			auto first = buf.find(next);
			auto last = buf.find(e);
			for(auto it = first; it != std::next(last); ++it)
				ok = AppendPayload(it->second.payload, frame) && ok;
			buf.erase(first, std::next(last));
			next = e + 1;
			gap_since = -1;
			if(!ok || frame.empty())
			{
				lost_pending++;
				dropped++;
				need_key = true;
				if(cb.on_keyframe_request)
					cb.on_keyframe_request();
				continue;
			}
			if(need_key)
			{
				if(!IsKeyframe(frame))
				{
					dropped++;
					continue;
				}
				need_key = false;
			}
			delivered++;
			int32_t lost = lost_pending;
			lost_pending = 0;
			if(cb.on_frame)
				cb.on_frame(std::move(frame), lost);
			continue;
		}
		// `e` is the first packet not here. A gap if something later already arrived.
		if(buf.empty() || buf.rbegin()->first < e)
			return;
		if(gap_since < 0)
			gap_since = now_ms;
		int added = 0;
		for(uint64_t s = e; s < highest && added < 256; s++)
		{
			if(!buf.count(s) && !missing.count(s))
			{
				missing[s] = Missing{now_ms, now_ms, 0};
				added++;
			}
		}
		Nack(now_ms);
		if(now_ms - gap_since >= kGiveUpMs)
		{
			GiveUp();
			if(resync)
				return;
			continue;
		}
		return;
	}
}

} // namespace node
