// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#include "webrtcpeer.hpp"
#include "connection.hpp"

#include <cstdlib>

#include <random>
#include <sstream>
#include <vector>

namespace bridge {

static const char *const kPlayoutDelayUri = "http://www.webrtc.org/experiments/rtp-hdrext/playout-delay";
static constexpr int kPlayoutDelayExtId = 6;

static constexpr int VIDEO_PT = 96;
static constexpr int AUDIO_PT = 111;

WebRtcPeer::WebRtcPeer(PeerOptions options, PeerCallbacks callbacks)
	: options(std::move(options)), callbacks(std::move(callbacks))
{
}

WebRtcPeer::~WebRtcPeer() { Close(); }

std::string WebRtcPeer::RewriteCandidate(const std::string &candidate) const
{
	if(options.announce_ip.empty() || options.announce_ip == options.bind_ip)
		return candidate;
	// candidate:<foundation> <component> <transport> <priority> <address> <port> typ ...
	std::istringstream in(candidate);
	std::vector<std::string> f;
	std::string tok;
	while(in >> tok)
		f.push_back(tok);
	if(f.size() < 8 || f[7] != "host")
		return candidate;
	f[4] = options.announce_ip;
	std::string out;
	for(size_t i = 0; i < f.size(); i++)
		out += (i ? " " : "") + f[i];
	return out;
}

void WebRtcPeer::Start()
{
	rtc::Configuration config;
	// Single host candidate on the Tailscale IP, no STUN/TURN: the tunnel does NAT
	// traversal, and offering LAN/Wi-Fi/ZeroTier candidates would only add ICE checks
	// or pick a non-tunnel path (TS-03, TS-06 "Ruta directa").
	if(!options.bind_ip.empty())
		config.bindAddress = options.bind_ip;
	config.portRangeBegin = options.port_min;
	config.portRangeEnd = options.port_max;
	config.mtu = 1280;
	config.disableAutoNegotiation = true;

	pc = std::make_shared<rtc::PeerConnection>(config);

	pc->onLocalDescription([this](rtc::Description d) {
		if(callbacks.on_local_description)
			callbacks.on_local_description(d.typeString(), std::string(d));
	});
	pc->onLocalCandidate([this](rtc::Candidate c) {
		std::string line = RewriteCandidate(std::string(c));
		// Connection mode (TS-19): offer only the paths the mode allows (LAN and/or Tailscale).
		if(!CandidateAllowed(line, options.allowed_ips))
			return;
		if(callbacks.on_local_candidate)
			callbacks.on_local_candidate(line, c.mid());
	});
	pc->onStateChange([this](rtc::PeerConnection::State s) {
		const char *name = nullptr;
		switch(s)
		{
			case rtc::PeerConnection::State::Connecting: name = "connecting"; break;
			case rtc::PeerConnection::State::Connected: name = "connected"; break;
			case rtc::PeerConnection::State::Disconnected:
			case rtc::PeerConnection::State::Failed: name = "failed"; break;
			case rtc::PeerConnection::State::Closed: name = "closed"; break;
			default: break;
		}
		if(name && callbacks.on_state)
			callbacks.on_state(name);
	});

	std::random_device rd;
	std::mt19937 rng(rd());
	const uint32_t video_ssrc = rng(), audio_ssrc = rng();
	const std::string cname = "chiaki-web";

	// ---- video: H.264, profile from the console's SPS ----
	rtc::Description::Video vdesc("video", rtc::Description::Direction::SendOnly);
	// The console sends Main/High, but Safari only negotiates Constrained High (640c) and
	// Constrained Baseline (42e0) and rejects the whole video m-line otherwise. Offer the
	// console's profile first plus those two at the same level; the decoders handle the
	// stream either way. The answer's first payload type decides (SetRemoteAnswer).
	const std::string &plid = options.h264_profile_level_id;
	const std::string level = plid.size() == 6 ? plid.substr(4) : "1f";
	int pt = VIDEO_PT;
	for(const std::string &p : {plid, "640c" + level, "42e0" + level})
	{
		bool dup = false;
		for(const auto &[other_pt, other] : video_pts)
			dup = dup || other == p;
		if(dup)
			continue;
		vdesc.addH264Codec(pt, "profile-level-id=" + p + ";packetization-mode=1;level-asymmetry-allowed=1");
		video_pts.emplace_back(pt++, p);
	}
	if(options.zero_playout_delay)
		vdesc.addExtMap(rtc::Description::Entry::ExtMap(kPlayoutDelayExtId, kPlayoutDelayUri));
	vdesc.addSSRC(video_ssrc, cname, "chiaki", "video");
	// The browser reads the priority from here to set its jitter buffer target (TS-13).
	vdesc.addAttribute("x-chiaki-latency-mode:" + options.latency_mode);
	video = pc->addTrack(vdesc);
	video_cfg = std::make_shared<rtc::RtpPacketizationConfig>(video_ssrc, cname, VIDEO_PT, rtc::H264RtpPacketizer::ClockRate);
	auto vpack = std::make_shared<rtc::H264RtpPacketizer>(rtc::NalUnit::Separator::StartSequence, video_cfg, kMaxRtpFragment);
	vpack->addToChain(std::make_shared<rtc::RtcpSrReporter>(video_cfg));
	vpack->addToChain(std::make_shared<rtc::RtcpNackResponder>());
	vpack->addToChain(std::make_shared<rtc::PliHandler>([this]() {
		if(callbacks.on_keyframe_request)
			callbacks.on_keyframe_request();
	}));
	video->setMediaHandler(vpack);
	video->onOpen([this]() {
		video_open = true;
		if(callbacks.on_media_ready)
			callbacks.on_media_ready();
	});
	video->onClosed([this]() { video_open = false; });

	// ---- audio: Opus 48 kHz stereo, passthrough from the console ----
	rtc::Description::Audio adesc("audio", rtc::Description::Direction::SendOnly);
	adesc.addOpusCodec(AUDIO_PT);
	// Separate stream id from the video on purpose: browsers lip-sync tracks of the same
	// stream, delaying video to match audio. For a game, video latency wins (T-01 spike).
	// Sharing it ("smooth" in a first try of TS-13) delayed the video ~570 ms.
	adesc.addSSRC(audio_ssrc, cname, "chiaki-audio", "audio");
	audio = pc->addTrack(adesc);
	audio_cfg = std::make_shared<rtc::RtpPacketizationConfig>(audio_ssrc, cname, AUDIO_PT, rtc::OpusRtpPacketizer::DefaultClockRate);
	auto apack = std::make_shared<rtc::OpusRtpPacketizer>(audio_cfg);
	apack->addToChain(std::make_shared<rtc::RtcpSrReporter>(audio_cfg));
	audio->setMediaHandler(apack);
	audio->onOpen([this]() { audio_open = true; });
	audio->onClosed([this]() { audio_open = false; });

	// ---- microphone transceiver, reserved for v0.3.0 (TS-11): inactive ----
	rtc::Description::Audio mdesc("mic", rtc::Description::Direction::Inactive);
	mdesc.addOpusCodec(AUDIO_PT);
	mic = pc->addTrack(mdesc);

	// ---- data channels ----
	rtc::DataChannelInit input_init;
	input_init.reliability.unordered = true;
	input_init.reliability.maxRetransmits = 0u;
	input_dc = pc->createDataChannel("input", input_init);
	input_dc->onMessage(
		[this](rtc::binary b) {
			if(callbacks.on_input)
				callbacks.on_input(reinterpret_cast<const uint8_t *>(b.data()), b.size());
		},
		[](rtc::string) {});

	// Audio as chiaki plays it (TS-13): Opus packets the browser decodes and queues itself, with
	// no jitter buffer of its own. Lost packets are not resent. Used only after the browser opts in
	// with one byte (kAudioDcOptIn); until then (and in browsers without WebCodecs) the audio track.
	rtc::DataChannelInit audio_init;
	audio_init.reliability.unordered = true;
	audio_init.reliability.maxRetransmits = 0u;
	audio_dc = pc->createDataChannel("audio", audio_init);
	audio_dc->onMessage(
		[this](rtc::binary b) {
			if(b.size() != 1)
				return;
			if(static_cast<uint8_t>(b[0]) == kAudioDcOptIn)
				audio_over_dc = true;
			else if(static_cast<uint8_t>(b[0]) == kNativeOptIn)
			{
				native = true;
				audio_over_dc = true;
			}
		},
		[](rtc::string) {});

	control_dc = pc->createDataChannel("control");
	control_dc->onMessage([](rtc::binary) {}, [this](rtc::string s) {
		if(callbacks.on_control)
			callbacks.on_control(s);
	});

	t0 = std::chrono::steady_clock::now();
	frame_clock = FrameClock(options.fps);
	pc->setLocalDescription(rtc::Description::Type::Offer);
}

void WebRtcPeer::SetRemoteAnswer(const std::string &sdp)
{
	if(!pc || closed)
		return;
	// Send with the first video payload type the browser accepted ("m=video <port> <proto> <pt> ...").
	std::istringstream lines(sdp);
	std::string line;
	bool in_video = false;
	while(std::getline(lines, line))
	{
		if(!line.empty() && line.back() == '\r')
			line.pop_back();
		if(line.rfind("m=", 0) == 0)
			in_video = line.rfind("m=video ", 0) == 0;
		// playout-delay accepted for the video: write min = max = 0 in every packet (TS-13).
		if(in_video && options.zero_playout_delay && line.rfind("a=extmap:", 0) == 0 && line.find(kPlayoutDelayUri) != std::string::npos)
		{
			int id = std::atoi(line.c_str() + 9);
			if(id > 0 && id <= 14)
			{
				video_cfg->playoutDelayId = static_cast<uint8_t>(id);
				video_cfg->playoutDelayMin = 0;
				video_cfg->playoutDelayMax = 0;
				playout_delay_active = true;
			}
		}
		if(line.rfind("m=video ", 0) != 0)
			continue;
		std::istringstream f(line);
		std::string m, port, proto;
		int pt = -1;
		f >> m >> port >> proto >> pt;
		for(const auto &[offered, profile] : video_pts)
			if(offered == pt && port != "0")
			{
				video_cfg->payloadType = static_cast<uint8_t>(pt);
				negotiated_profile = profile;
			}
	}
	pc->setRemoteDescription(rtc::Description(sdp, rtc::Description::Type::Answer));
}

void WebRtcPeer::AddRemoteCandidate(const std::string &candidate, const std::string &mid)
{
	if(pc && !closed && !candidate.empty())
		pc->addRemoteCandidate(rtc::Candidate(candidate, mid));
}

void WebRtcPeer::Close()
{
	if(closed.exchange(true))
		return;
	video_open = false;
	audio_open = false;
	// Callbacks capture `this`: detach them before closing so none fires after we are gone.
	for(auto ch : std::initializer_list<std::shared_ptr<rtc::Channel>>{video, audio, mic, input_dc, control_dc, audio_dc})
		if(ch)
			ch->resetCallbacks();
	if(pc)
	{
		pc->resetCallbacks();
		pc->close();
	}
}

void WebRtcPeer::SendVideo(const uint8_t *data, size_t size, int32_t frames_lost)
{
	if(!video_open || closed)
		return;
	std::lock_guard<std::mutex> lock(send_mutex);
	// Stamped by frame position, anchored to the monotonic clock (FrameClock, TS-13 §6).
	std::chrono::duration<double> arrival = std::chrono::steady_clock::now() - t0;
	std::chrono::duration<double> ts(frame_clock.Next(arrival.count(), frames_lost));
	clock_resyncs = frame_clock.Resyncs();
	auto t = std::chrono::steady_clock::now();
	try
	{
		video->sendFrame(reinterpret_cast<const rtc::byte *>(data), size, rtc::FrameInfo(ts));
	}
	catch(const std::exception &)
	{
	}
	int64_t us = std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now() - t).count();
	int64_t prev = max_send_us.load();
	while(us > prev && !max_send_us.compare_exchange_weak(prev, us)) {}
}

void WebRtcPeer::SendHaptics(const uint8_t *data, size_t size)
{
	if(closed || !native || !audio_dc || !audio_dc->isOpen())
		return;
	std::lock_guard<std::mutex> lock(send_mutex);
	auto frame = EncodeAudioDcFrame(haptics_seq++, 0, data, size, kHapticsDcVersion);
	try
	{
		audio_dc->send(reinterpret_cast<const rtc::byte *>(frame.data()), frame.size());
	}
	catch(const std::exception &)
	{
	}
}

void WebRtcPeer::SendAudio(const uint8_t *data, size_t size, uint32_t samples)
{
	if(closed)
		return;
	if(audio_over_dc && audio_dc && audio_dc->isOpen())
	{
		std::lock_guard<std::mutex> lock(send_mutex);
		auto frame = EncodeAudioDcFrame(audio_seq++, audio_ts, data, size);
		try
		{
			audio_dc->send(reinterpret_cast<const rtc::byte *>(frame.data()), frame.size());
		}
		catch(const std::exception &)
		{
		}
		audio_ts += samples;
		return;
	}
	if(!audio_open)
		return;
	std::lock_guard<std::mutex> lock(send_mutex);
	try
	{
		audio->sendFrame(reinterpret_cast<const rtc::byte *>(data), size,
			rtc::FrameInfo(audio_cfg->startTimestamp + audio_ts));
	}
	catch(const std::exception &)
	{
	}
	audio_ts += samples;
}

void WebRtcPeer::SendControl(const std::string &json)
{
	if(closed || !control_dc || !control_dc->isOpen())
		return;
	try
	{
		control_dc->send(json);
	}
	catch(const std::exception &)
	{
	}
}

std::optional<std::chrono::milliseconds> WebRtcPeer::Rtt()
{
	if(!pc || closed)
		return std::nullopt;
	return pc->rtt();
}

std::optional<std::string> WebRtcPeer::LocalAddress()
{
	if(!pc || closed)
		return std::nullopt;
	rtc::Candidate local, remote;
	if(!pc->getSelectedCandidatePair(&local, &remote))
		return std::nullopt;
	return local.address();
}

std::optional<std::string> WebRtcPeer::RemoteAddress()
{
	if(!pc || closed)
		return std::nullopt;
	rtc::Candidate local, remote;
	if(!pc->getSelectedCandidatePair(&local, &remote))
		return std::nullopt;
	return remote.address();
}

} // namespace bridge
