// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Node transport (TS-18): the stream comes from chiaki-web-bridge on the home PC (over Tailscale)
// instead of from the console. It feeds the very sinks a ChiakiSession would call, so the decoder,
// the audio queue, the haptics (Steam Deck trackpads, DualSense) and the event handling of
// StreamSession stay the same. Plain C++ on libdatachannel and json-c, without Qt.

#ifndef CHIAKI_NODETRANSPORT_H
#define CHIAKI_NODETRANSPORT_H

#include <chiaki/controller.h>
#include <chiaki/log.h>
#include <chiaki/session.h>

#include "nodeprotocol.h"

#include <atomic>
#include <condition_variable>
#include <functional>
#include <cstdint>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <thread>
#include <vector>

namespace node {

struct Peer;

/** The callbacks a ChiakiSession would call; copied from a session set up with the usual setters. */
struct Sinks
{
	ChiakiEventCallback event_cb = nullptr;
	void *event_cb_user = nullptr;
	ChiakiVideoSampleCallback video_cb = nullptr;
	void *video_cb_user = nullptr;
	ChiakiAudioSink audio = {};
	ChiakiAudioSink haptics = {}; // frame_cb null: DualSense features off
};

/** A console of the node (`hosts.list`). */
struct NodeHost
{
	std::string id;
	std::string nickname;
	std::string address;
	std::string state; // ready | standby | unknown
	bool registered = false;
	bool ps5 = true;
};

/** Last `stats` from the bridge, for the overlay (FS-16 R4). */
struct NodeStats
{
	double bitrate_kbps = 0;
	double fps = 0;
	double rtt_ms = -1;
	uint64_t session_bytes = 0;
	int frames_lost = 0;
	std::string ts_path;      // direct | derp:<region> | local | unknown
	std::string connection;   // lan | tailscale
	std::string latency_mode; // low | balanced | smooth
	uint64_t frames_dropped_here = 0;
	uint64_t nacks = 0;
};

/** One request to the node, synchronously: `hosts.list`. False and `error` on failure. */
bool ListHosts(const std::string &node_address, std::vector<NodeHost> *hosts, std::string *error, int timeout_ms = 5000);
/** `hosts.wake`: the node wakes a console in standby. */
bool WakeHost(const std::string &node_address, const std::string &host_id, std::string *error, int timeout_ms = 5000);

class NodeTransport
{
public:
	NodeTransport(ChiakiLog *log, const std::string &node_address, const std::string &host_id, const Sinks &sinks);
	~NodeTransport();
	NodeTransport(const NodeTransport &) = delete;
	NodeTransport &operator=(const NodeTransport &) = delete;

	/** Connects to the node and asks it for the session. The outcome comes as events (CONNECTED, QUIT). */
	bool Start(std::string *error);
	/** Asks the node to end the session (and put the console to rest). QUIT follows. */
	void Stop(bool sleep);
	void SetControllerState(const ChiakiControllerState &state);
	void SetLoginPin(const std::string &pin);
	void GoHome();
	void RequestIdr();
	void KeyboardSetText(const std::string &text);
	void KeyboardAccept();
	void KeyboardReject();
	/** Not from inside the video callback (it holds the assembler lock): use BitrateKbps() there. */
	NodeStats Stats();
	double BitrateKbps();

private:
	ChiakiLog *log;
	std::string url;
	std::string host_id;
	Sinks sinks;

	std::mutex mutex;
	std::shared_ptr<Peer> peer; // WebSocket, PeerConnection, channels
	std::unique_ptr<H264Assembler> assembler;
	H264Assembler::Callbacks assembler_callbacks;
	std::mutex video_mutex;
	NodeStats stats;
	std::atomic<bool> running{false}, quit_sent{false}, connected_sent{false}, stopping{false};
	std::string quit_text; // outlives the QUIT event
	int64_t stop_deadline_ms = 0;

	// Controller: sent on change and every 50 ms, like the web app.
	ChiakiControllerState controller = {};
	uint16_t input_seq = 0;
	bool controller_dirty = true;
	int64_t last_input_ms = 0;

	// Audio: chiaki's Opus sink wants a header first.
	bool audio_header_sent = false;
	uint32_t audio_frame_size = 0;
	std::optional<uint16_t> last_audio_seq, last_haptics_seq;

	std::thread worker;
	std::condition_variable worker_cv;

	void Send(const std::string &json);
	void OnSignal(const std::string &text);
	void OnOffer(const std::string &sdp);
	void OnControl(const std::string &text);
	void OnAudioChannel(const uint8_t *data, size_t size);
	void OnRtp(const uint8_t *data, size_t size);
	void SendRtcp(const std::vector<uint8_t> &packet);
	void Event(ChiakiEvent &event);
	void Quit(ChiakiQuitReason reason, const std::string &text);
	void Connected();
	void WorkerMain();
	void SendInput(int64_t now_ms);
};

} // namespace node

#endif
