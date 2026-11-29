// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Video RTP timestamps by frame position (TS-13 §6): the console encodes at a fixed rate, so frame
// n is stamped anchor + n / fps instead of with its arrival time. The browser then renders an even
// cadence and absorbs arrival jitter in its buffer. Lost frames advance the count. The anchor follows
// arrival slowly (kSlew per frame, ~2 s at 60 fps), so a console clock a little off its nominal rate
// never piles up; past kMaxDrift (a stall) it moves to arrival at once.
// Stamps never go backwards.

#pragma once

#include <cmath>
#include <cstdint>

class FrameClock
{
public:
	static constexpr double kMaxDrift = 0.05; // s
	static constexpr double kSlew = 0.01;

	explicit FrameClock(double fps) : period(fps > 0 ? 1.0 / fps : 1.0 / 60) {}

	/** Timestamp (s) for the next frame, which arrived at `arrival` s and follows `frames_lost` lost ones. */
	double Next(double arrival, int32_t frames_lost)
	{
		if(!started)
		{
			started = true;
			anchor = arrival;
			index = 0;
			last = arrival;
			return arrival;
		}
		index += 1 + (frames_lost > 0 ? frames_lost : 0);
		double ts = anchor + index * period;
		if(std::fabs(arrival - ts) > kMaxDrift)
		{
			anchor = arrival;
			index = 0;
			ts = arrival;
			resyncs++;
		}
		else
			anchor += kSlew * (arrival - ts);
		if(ts <= last)
			ts = last + 0.001;
		last = ts;
		return ts;
	}

	uint64_t Resyncs() const { return resyncs; }

private:
	double period;
	bool started = false;
	double anchor = 0;
	uint64_t index = 0;
	double last = 0;
	uint64_t resyncs = 0;
};
