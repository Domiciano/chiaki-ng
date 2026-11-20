// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#pragma once

#include <nlohmann/json.hpp>

#include <chrono>
#include <cstdint>
#include <map>
#include <mutex>
#include <optional>
#include <string>
#include <vector>

namespace bridge {

// Estimated on-the-wire bytes per packet between bridge and browser over Tailscale, on top
// of the payload: inner IPv4 (20) + UDP (8) + WireGuard (32) + outer IPv4 (20) + UDP (8) = 88,
// plus RTP (12) + SRTP tag (10) + FU-A (2) for media, or SCTP + DTLS (~65) for data channels.
// Mobile plans bill these too. Over a DERP relay (TLS over TCP) the real figure differs a bit.
constexpr uint64_t kMediaPacketOverhead = 112;
constexpr uint64_t kDataPacketOverhead = 153;

struct SessionUsage
{
	uint64_t down = 0; // bridge -> browser: video + audio
	uint64_t up = 0;   // browser -> bridge: controller input
	uint64_t Total() const { return down + up; }
};

// One streaming session in the history. The network is the player's answer when the
// session ends ("wifi" | "mobile"); empty until answered.
struct SessionRecord
{
	int64_t id = 0;       // start time in ms since the epoch, unique per console
	std::string started;  // ISO-8601 UTC
	std::string month;    // "YYYY-MM", local time (billing months follow the local calendar)
	uint64_t seconds = 0;
	uint64_t bytes = 0;
	std::string network;
};

// Data used per console, to keep track of mobile data (FS-06).
// usage.json: { "<hostId>": { "since": ..., "sessions": [ {id, startedAt, month, seconds, bytes, network}, ... ] } }
struct HostUsage
{
	std::string since; // ISO-8601 UTC: first session or last reset
	std::vector<SessionRecord> sessions; // oldest first
};

constexpr size_t kMaxSessionsPerHost = 1000;
constexpr size_t kHistoryInReply = 100;

bool IsNetwork(const std::string &n); // "wifi" | "mobile"
// Totals (all time and current month, split by network) plus the latest sessions, newest first.
nlohmann::json UsageToJson(const HostUsage &u, const std::string &current_month);

class UsageStore
{
public:
	explicit UsageStore(std::string path);
	bool Load();
	HostUsage Get(const std::string &host_id) const;
	// Returns the new session's id.
	int64_t Record(const std::string &host_id, uint64_t bytes, std::chrono::system_clock::time_point started,
		std::chrono::system_clock::time_point ended);
	bool Tag(const std::string &host_id, int64_t session_id, const std::string &network); // false if not found
	bool Reset(const std::string &host_id); // clear the history, keep the console
	bool Remove(const std::string &host_id);

	static std::string IsoUtc(std::chrono::system_clock::time_point t);
	static std::string LocalMonth(std::chrono::system_clock::time_point t);

private:
	std::string path;
	mutable std::mutex mutex;
	std::map<std::string, HostUsage> hosts;

	bool Save(); // caller holds mutex
};

} // namespace bridge
