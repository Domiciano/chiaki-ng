// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
#include "streamsession.hpp"
#include "connection.hpp"
#include "hex.hpp"
#include "nativeevents.hpp"

#include <chiaki/audio.h>

#include <nlohmann/json.hpp>

#include <cstring>

namespace bridge {

static int64_t NowMs()
{
	return std::chrono::duration_cast<std::chrono::milliseconds>(
		std::chrono::steady_clock::now().time_since_epoch()).count();
}

StreamSession::StreamSession(ChiakiLog *log, PeerOptions peer_options, const Tailscale *tailscale, SessionEvents events)
	: log(log), peer_options(std::move(peer_options)), tailscale(tailscale), events(std::move(events))
{
}

StreamSession::~StreamSession()
{
	{
		std::lock_guard<std::mutex> lock(stats_mutex);
		stats_stop = true;
	}
	stats_cv.notify_all();
	if(stats_thread.joinable())
		stats_thread.join();

	if(psn_connecting && holepunch)
		chiaki_holepunch_main_thread_cancel(holepunch, true);
	if(psn_thread.joinable())
		psn_thread.join();
	if(session_started)
	{
		chiaki_session_stop(&session);
		chiaki_session_join(&session);
	}
	if(peer_thread.joinable())
		peer_thread.join();
	{
		std::lock_guard<std::mutex> lock(peer_mutex);
		if(peer)
			peer->Close();
		peer.reset();
	}
	if(session_inited)
		chiaki_session_fini(&session);
}

bool StreamSession::Start(const RegisteredHost &host, const std::string &address, const StreamSettings &settings, std::string *error,
	const PsnConnect *psn)
{
	host_address = address;
	profile = settings.VideoProfile();
	latency_mode = settings.latency_mode;
	zero_playout_delay = latency_mode == "low";

	ChiakiConnectInfo info = {};
	info.ps5 = host.IsPs5();
	info.host = host_address.c_str();
	std::memcpy(info.regist_key, host.regist_key.data(), sizeof(info.regist_key));
	std::memcpy(info.morning, host.morning.data(), sizeof(info.morning));
	info.video_profile = profile;
	info.video_profile_auto_downgrade = true;
	info.enable_keyboard = true;
	info.enable_dualsense = true;
	info.audio_video_disabled = CHIAKI_NONE_DISABLED;
	info.auto_regist = false;
	info.holepunch_session = nullptr;
	info.rudp_sock = nullptr;
	info.packet_loss_max = 0.05;
	info.enable_idr_on_fec_failure = true;
	if(host.psn_account_id)
		std::memcpy(info.psn_account_id, host.psn_account_id->data(), CHIAKI_PSN_ACCOUNT_ID_SIZE);
	if(psn)
	{
		// Same order as chiaki-ng's StreamSession::InitiatePsnConnection (TS-19).
		holepunch = chiaki_holepunch_session_init(psn->token.c_str(), log);
		if(!holepunch)
		{
			if(error)
				*error = "No se pudo iniciar la conexión por PlayStation Network.";
			return false;
		}
		chiaki_holepunch_session_force_port_guessing(holepunch, psn->port_guessing);
		info.holepunch_session = holepunch;
		auto acc = Base64Decode(psn->account_id);
		if(acc && acc->size() == CHIAKI_PSN_ACCOUNT_ID_SIZE)
			std::memcpy(info.psn_account_id, acc->data(), CHIAKI_PSN_ACCOUNT_ID_SIZE);
	}

	ChiakiErrorCode err = chiaki_session_init(&session, &info, log);
	if(err != CHIAKI_ERR_SUCCESS)
	{
		if(holepunch)
		{
			chiaki_holepunch_session_fini(holepunch); // chiaki_session_fini would own it
			holepunch = nullptr;
		}
		if(error)
			*error = std::string("session init failed: ") + chiaki_error_string(err);
		return false;
	}
	session_inited = true;

	// Sinks before chiaki_session_start, same order as gui/src/streamsession.cpp.
	ChiakiAudioSink audio_sink = {};
	audio_sink.user = this;
	audio_sink.header_cb = AudioHeaderCb;
	audio_sink.frame_cb = AudioFrameCb;
	chiaki_session_set_audio_sink(&session, &audio_sink);
	// PS5 games vibrate through haptic audio, converted to rumble (TS-05, FS-05 R4).
	ChiakiAudioSink haptics_sink = {};
	haptics_sink.user = this;
	haptics_sink.frame_cb = HapticsFrameCb;
	chiaki_session_set_haptics_sink(&session, &haptics_sink);
	chiaki_session_set_video_sample_cb(&session, VideoCb, this);
	chiaki_session_set_event_cb(&session, EventCb, this);

	if(psn)
	{
		// Hole punching takes seconds: off the signaling thread, then chiaki_session_start.
		CHIAKI_LOGI(log, "Connecting to the console through PSN (%ux%u@%u, %u kbps)", profile.width, profile.height, profile.max_fps, profile.bitrate);
		if(events.on_state)
			events.on_state("connecting");
		psn_connecting = true;
		psn_thread = std::thread(&StreamSession::PsnConnectAndStart, this, psn->duid_hex);
		stats_thread = std::thread(&StreamSession::StatsLoop, this);
		return true;
	}

	err = chiaki_session_start(&session);
	if(err != CHIAKI_ERR_SUCCESS)
	{
		if(error)
			*error = std::string("session start failed: ") + chiaki_error_string(err);
		return false;
	}
	session_started = true;
	CHIAKI_LOGI(log, "Session started with %s (%ux%u@%u, %u kbps, latency %s)", host_address.c_str(),
		profile.width, profile.height, profile.max_fps, profile.bitrate, latency_mode.c_str());
	if(events.on_state)
		events.on_state("connecting");
	stats_thread = std::thread(&StreamSession::StatsLoop, this);
	return true;
}

void StreamSession::PsnConnectAndStart(std::string duid_hex)
{
	// chiaki-ng: StreamSession::ConnectPsnConnection, then Start().
	const char *step = "";
	ChiakiErrorCode err = CHIAKI_ERR_SUCCESS;
	auto duid = HexDecode(duid_hex);
	if(!duid || duid->empty())
	{
		step = "duid";
		err = CHIAKI_ERR_INVALID_DATA;
	}
	if(err == CHIAKI_ERR_SUCCESS && (err = chiaki_holepunch_upnp_discover(holepunch)) != CHIAKI_ERR_SUCCESS)
		step = "upnp";
	if(err == CHIAKI_ERR_SUCCESS && (err = chiaki_holepunch_session_create(holepunch)) != CHIAKI_ERR_SUCCESS)
		step = "create";
	if(err == CHIAKI_ERR_SUCCESS && (err = holepunch_session_create_offer(holepunch)) != CHIAKI_ERR_SUCCESS)
		step = "offer";
	if(err == CHIAKI_ERR_SUCCESS && (err = chiaki_holepunch_session_start(holepunch, duid->data(), CHIAKI_HOLEPUNCH_CONSOLE_TYPE_PS5)) != CHIAKI_ERR_SUCCESS)
		step = "start";
	if(err == CHIAKI_ERR_SUCCESS && (err = chiaki_holepunch_session_punch_hole(holepunch, CHIAKI_HOLEPUNCH_PORT_TYPE_CTRL)) != CHIAKI_ERR_SUCCESS)
		step = "punch ctrl";
	if(err == CHIAKI_ERR_SUCCESS && (err = chiaki_session_start(&session)) != CHIAKI_ERR_SUCCESS)
		step = "session start";
	if(err != CHIAKI_ERR_SUCCESS)
	{
		psn_connecting = false;
		CHIAKI_LOGE(log, "PSN connection failed at %s: %s", step, chiaki_error_string(err));
		End(err == CHIAKI_ERR_CANCELED ? "stopped" : "internet_failed",
			err == CHIAKI_ERR_CANCELED ? "Sesión detenida."
				: std::string("No se pudo conectar por internet con el PS5 (") + step + "). Prueba con Tailscale o revisa UPnP en el router de casa.");
		return;
	}
	session_started = true;
	psn_connecting = false;
	CHIAKI_LOGI(log, "Session started through PSN");
}

void StreamSession::Stop(bool sleep)
{
	if(psn_connecting && holepunch)
	{
		chiaki_holepunch_main_thread_cancel(holepunch, true);
		return;
	}
	if(!session_started)
		return;
	if(sleep)
		chiaki_session_goto_bed(&session);
	chiaki_session_stop(&session); // the QUIT event follows from the session thread
}

void StreamSession::CreatePeer(const std::string &profile_level_id)
{
	PeerOptions opts = peer_options;
	opts.h264_profile_level_id = profile_level_id;
	opts.zero_playout_delay = zero_playout_delay;
	opts.latency_mode = latency_mode;
	opts.fps = profile.max_fps;
	PeerCallbacks cb;
	cb.on_local_description = [this](const std::string &type, const std::string &sdp) {
		if(events.on_local_description)
			events.on_local_description(type, sdp);
	};
	cb.on_local_candidate = [this](const std::string &c, const std::string &mid) {
		if(events.on_local_candidate)
			events.on_local_candidate(c, mid);
	};
	cb.on_state = [this](const std::string &s) {
		if(s == "connected")
		{
			peer_connected = true;
			MaybeReportStreaming();
		}
		else if(s == "failed" || s == "closed")
		{
			peer_connected = false;
			End("webrtc_" + s, s == "failed" ? "No se pudo establecer el video (WebRTC)." : "El navegador cerró la conexión.");
		}
	};
	cb.on_media_ready = [this]() {
		CHIAKI_LOGI(log, "WebRTC video track open, requesting IDR");
		last_idr_request_ms = 0;
		RequestIdr();
	};
	cb.on_keyframe_request = [this]() { RequestIdr(); };
	cb.on_input = [this](const uint8_t *d, size_t n) { HandleInput(d, n); };
	cb.on_control = [this](const std::string &j) { HandleControl(j); };

	auto p = std::make_unique<WebRtcPeer>(opts, cb);
	WebRtcPeer *raw = p.get();
	{
		std::lock_guard<std::mutex> lock(peer_mutex);
		peer = std::move(p);
	}
	CHIAKI_LOGI(log, "Creating WebRTC offer (H.264 profile-level-id=%s)", profile_level_id.c_str());
	raw->Start();
}

void StreamSession::RequestIdr()
{
	// At most one every 500 ms (TS-03).
	int64_t now = NowMs();
	int64_t last = last_idr_request_ms.load();
	if(last && now - last < 500)
		return;
	last_idr_request_ms = now;
	if(session_started)
		chiaki_session_request_idr(&session);
}

void StreamSession::MaybeReportStreaming()
{
	if(chiaki_connected && peer_connected && !streaming_reported.exchange(true))
		if(events.on_state)
			events.on_state("streaming");
}

void StreamSession::End(const std::string &reason, const std::string &text)
{
	if(ended.exchange(true))
		return;
	if(events.on_ended)
		events.on_ended(reason, text);
}

void StreamSession::OnRemoteAnswer(const std::string &sdp)
{
	std::lock_guard<std::mutex> lock(peer_mutex);
	if(!peer)
		return;
	peer->SetRemoteAnswer(sdp);
	if(peer->NegotiatedProfile().empty())
		CHIAKI_LOGW(log, "Browser rejected the H.264 video track (no offered profile accepted)");
	else
		CHIAKI_LOGI(log, "Browser accepted H.264 profile-level-id=%s", peer->NegotiatedProfile().c_str());
	if(zero_playout_delay)
		CHIAKI_LOGI(log, "playout-delay 0/0 %s", peer->PlayoutDelayActive() ? "active" : "not accepted by the browser");
}

void StreamSession::OnRemoteCandidate(const std::string &candidate, const std::string &mid)
{
	std::lock_guard<std::mutex> lock(peer_mutex);
	if(peer)
		peer->AddRemoteCandidate(candidate, mid);
}

void StreamSession::SetLoginPin(const std::string &pin)
{
	if(session_started)
		chiaki_session_set_login_pin(&session, reinterpret_cast<const uint8_t *>(pin.data()), pin.size());
}

void StreamSession::HandleInput(const uint8_t *data, size_t size)
{
	wire_up += size + kDataPacketOverhead;
	auto msg = DecodeInput(data, size);
	if(!msg)
	{
		CHIAKI_LOGW(log, "Dropping input message (size %zu, version %u)", size, size ? data[0] : 0);
		return;
	}
	std::lock_guard<std::mutex> lock(input_mutex);
	if(!input_seq.Accept(msg->seq))
		return;
	chiaki_session_set_controller_state(&session, &msg->state);
}

void StreamSession::HandleControl(const std::string &text)
{
	auto j = nlohmann::json::parse(text, nullptr, false);
	if(j.is_discarded() || !j.is_object())
		return;
	std::string type = j.value("type", std::string());
	if(type == "home")
		chiaki_session_go_home(&session);
	else if(type == "keyboard.set_text")
		chiaki_session_keyboard_set_text(&session, j.value("text", std::string()).c_str());
	else if(type == "keyboard.accept")
		chiaki_session_keyboard_accept(&session);
	else if(type == "keyboard.reject")
		chiaki_session_keyboard_reject(&session);
	else if(type == "idr")
		RequestIdr();
}

void StreamSession::StatsLoop()
{
	uint64_t last_frames = 0, last_bytes = 0, last_resyncs = 0;
	int tick = 0;
	std::string ts_path = "unknown";
	std::unique_lock<std::mutex> lock(stats_mutex);
	while(!stats_stop)
	{
		stats_cv.wait_for(lock, std::chrono::seconds(1));
		if(stats_stop)
			break;
		lock.unlock();

		uint64_t frames = stat_frames.load(), bytes = stat_bytes.load();
		uint64_t df = frames - last_frames, db = bytes - last_bytes;
		last_frames = frames;
		last_bytes = bytes;

		nlohmann::json s = {
			{"type", "stats"},
			{"fps", df},
			{"bitrateKbps", db * 8 / 1000},
			{"targetKbps", profile.bitrate},
			{"latencyMode", latency_mode},
			{"framesLost", stat_frames_lost.load()},
			{"sessionBytes", wire_down.load() + wire_up.load()},
			{"width", profile.width},
			{"height", profile.height},
		};
		std::optional<std::string> remote, local;
		uint64_t resyncs = 0;
		double max_send_ms = 0;
		auto lock_t0 = std::chrono::steady_clock::now();
		{
			std::lock_guard<std::mutex> pl(peer_mutex);
			if(peer)
			{
				resyncs = peer->ClockResyncs();
				max_send_ms = peer->TakeMaxSendMs();
				if(auto rtt = peer->Rtt())
					s["rttMs"] = rtt->count();
				remote = peer->RemoteAddress();
				local = peer->LocalAddress();
			}
		}
		double lock_ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - lock_t0).count();
		{
			// Hitch hunt: one line a second while frames arrive late, the stamps jump or a send blocks.
			double max_gap_ms = max_gap_us.exchange(0) / 1000.0;
			uint32_t gaps = long_gaps.exchange(0);
			if(resyncs < last_resyncs)
				last_resyncs = 0;
			if(gaps || resyncs != last_resyncs || max_send_ms > 10 || lock_ms > 5)
				CHIAKI_LOGI(log, "Timing: %llu frames, max gap %.1f ms, %u gaps >40 ms, lost %lld, clock resyncs +%llu, max send %.1f ms, stats lock %.1f ms",
					(unsigned long long)df, max_gap_ms, gaps, (long long)stat_frames_lost.load(),
					(unsigned long long)(resyncs - last_resyncs), max_send_ms, lock_ms);
			last_resyncs = resyncs;
		}
		if(local)
			s["connection"] = ConnectionOf(*local, peer_options.lan_ip); // TS-19
		if(tailscale && remote && (tick % 5 == 0))
			ts_path = tailscale->PathTo(*remote); // every 5 s (TS-06)
		s["tsPath"] = ts_path;
		if(remote)
			s["remoteAddress"] = *remote;
		tick++;
		{
			std::lock_guard<std::mutex> pl(peer_mutex);
			if(peer)
				peer->SendControl(s.dump());
		}
		lock.lock();
	}
}

bool StreamSession::VideoCb(uint8_t *buf, size_t size, int32_t frames_lost, bool recovered, void *user)
{
	auto self = static_cast<StreamSession *>(user);
	{
		int64_t now = std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
		int64_t last = self->last_frame_us.exchange(now);
		if(last)
		{
			int64_t gap = now - last;
			int64_t prev = self->max_gap_us.load();
			while(gap > prev && !self->max_gap_us.compare_exchange_weak(prev, gap)) {}
			if(gap > 40000)
				self->long_gaps++;
		}
	}
	if(frames_lost > 0)
	{
		self->stat_frames_lost += frames_lost;
		if(!recovered)
			self->RequestIdr();
	}
	bool keyframe = false;
	std::vector<uint8_t> frame = self->param_cache.Process(buf, size, &keyframe);

	WebRtcPeer *p;
	{
		std::lock_guard<std::mutex> lock(self->peer_mutex);
		p = self->peer.get();
	}
	if(!p)
	{
		// The offer waits for the first SPS so it carries the console's real profile.
		// Never build the peer on this thread: it is chiaki's Takion receive thread, and
		// blocking it drops packets from the console (seen in the T-01 spike as ~1 s of
		// corrupt frames right when the track opened).
		if(self->param_cache.ProfileLevel() && !self->peer_thread_started.exchange(true))
		{
			std::string profile_level = *self->param_cache.ProfileLevel();
			self->peer_thread = std::thread([self, profile_level]() { self->CreatePeer(profile_level); });
		}
		return true;
	}
	if(!p->MediaOpen())
		return true;
	p->SendVideo(frame.data(), frame.size(), frames_lost);
	self->stat_frames++;
	self->stat_bytes += frame.size();
	self->wire_down += frame.size() + (frame.size() + kMaxRtpFragment - 1) / kMaxRtpFragment * kMediaPacketOverhead;
	return true;
}

void StreamSession::AudioHeaderCb(ChiakiAudioHeader *header, void *user)
{
	auto self = static_cast<StreamSession *>(user);
	CHIAKI_LOGI(self->log, "Audio: %u ch, %u Hz, frame %u", header->channels, header->rate, header->frame_size);
	if(header->channels != 2 || header->rate != 48000)
		CHIAKI_LOGW(self->log, "Unexpected audio format; WebRTC Opus track assumes 2 ch at 48 kHz");
	if(header->frame_size)
		self->audio_frame_size = header->frame_size;
}

void StreamSession::AudioFrameCb(uint8_t *buf, size_t size, void *user)
{
	auto self = static_cast<StreamSession *>(user);
	WebRtcPeer *p;
	{
		std::lock_guard<std::mutex> lock(self->peer_mutex);
		p = self->peer.get();
	}
	if(p)
	{
		p->SendAudio(buf, size, self->audio_frame_size);
		if(p->MediaOpen()) // SendAudio drops frames until the peer is up
			self->wire_down += size + kMediaPacketOverhead + (p->AudioOverDataChannel() ? kAudioDcHeader : 0);
	}
}

void StreamSession::EventCb(ChiakiEvent *event, void *user)
{
	auto self = static_cast<StreamSession *>(user);
	auto send_control = [self](const nlohmann::json &j) {
		std::lock_guard<std::mutex> lock(self->peer_mutex);
		if(self->peer)
			self->peer->SendControl(j.dump());
	};
	// DualSense events for native clients only (TS-18): browsers cannot use them.
	auto send_native = [self](const nlohmann::json &j) {
		std::lock_guard<std::mutex> lock(self->peer_mutex);
		if(self->peer && self->peer->Native())
			self->peer->SendControl(j.dump());
	};
	if(auto j = NativeEventJson(*event))
		send_native(*j);
	switch(event->type)
	{
		case CHIAKI_EVENT_CONNECTED:
			CHIAKI_LOGI(self->log, "Console session connected");
			self->chiaki_connected = true;
			self->MaybeReportStreaming();
			break;
		case CHIAKI_EVENT_LOGIN_PIN_REQUEST:
			if(self->events.on_pin_request)
				self->events.on_pin_request(event->login_pin_request.pin_incorrect);
			break;
		case CHIAKI_EVENT_RUMBLE:
			send_control({{"type", "rumble"}, {"left", event->rumble.left}, {"right", event->rumble.right}, {"source", "rumble"}});
			break;
		case CHIAKI_EVENT_HAPTIC_INTENSITY:
		{
			float m = 1.0f;
			switch(event->intensity)
			{
				case Off: m = 0.0f; break;
				case Weak: m = 0.33f; break;
				case Medium: m = 0.5f; break;
				default: m = 1.0f; break;
			}
			std::lock_guard<std::mutex> lock(self->haptics_mutex);
			self->haptics.SetMultiplier(m);
			break;
		}
		case CHIAKI_EVENT_KEYBOARD_OPEN:
			send_control({{"type", "keyboard.open"}, {"text", event->keyboard.text_str ? event->keyboard.text_str : ""}});
			break;
		case CHIAKI_EVENT_KEYBOARD_TEXT_CHANGE:
			send_control({{"type", "keyboard.text"}, {"text", event->keyboard.text_str ? event->keyboard.text_str : ""}});
			break;
		case CHIAKI_EVENT_KEYBOARD_REMOTE_CLOSE:
			send_control({{"type", "keyboard.close"}});
			break;
		case CHIAKI_EVENT_QUIT:
		{
			std::string reason = std::to_string(static_cast<int>(event->quit.reason));
			std::string text = chiaki_quit_reason_string(event->quit.reason);
			if(event->quit.reason_str)
				text += std::string(": ") + event->quit.reason_str;
			CHIAKI_LOGI(self->log, "Session quit: %s", text.c_str());
			self->End(reason, text);
			break;
		}
		default:
			break;
	}
}

void StreamSession::HapticsFrameCb(uint8_t *buf, size_t size, void *user)
{
	auto self = static_cast<StreamSession *>(user);
	{
		// A native client plays the console's haptics itself (Steam Deck trackpads, DualSense).
		std::lock_guard<std::mutex> lock(self->peer_mutex);
		if(self->peer && self->peer->Native())
		{
			self->peer->SendHaptics(buf, size);
			return;
		}
	}
	std::optional<RumbleLevel> level;
	{
		std::lock_guard<std::mutex> lock(self->haptics_mutex);
		level = self->haptics.Push(buf, size);
	}
	if(!level)
		return;
	nlohmann::json j = {{"type", "rumble"}, {"left", level->left}, {"right", level->right}, {"source", "haptics"}};
	std::lock_guard<std::mutex> lock(self->peer_mutex);
	if(self->peer)
		self->peer->SendControl(j.dump());
}

} // namespace bridge
