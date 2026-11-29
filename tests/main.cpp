// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Bridge unit tests (TS-07): input codec against shared vectors, stores, signaling helpers.

#include "audioframe.hpp"
#include "frameclock.hpp"
#include "nativeevents.hpp"
#include "connection.hpp"
#include "psnauth.hpp"
#include "desktopimport.hpp"
#include "h264.hpp"
#include "hapticsrumble.hpp"
#include "hex.hpp"
#include "hoststore.hpp"
#include "inputcodec.hpp"
#include "settingsstore.hpp"
#include "usagestore.hpp"
#include "signalserver.hpp"
#include "tailscale.hpp"

#include <nlohmann/json.hpp>

#include <cmath>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <functional>
#include <string>
#include <vector>

static int g_failed = 0, g_checks = 0;

#define CHECK(cond) do { g_checks++; if(!(cond)) { g_failed++; std::fprintf(stderr, "  FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond); } } while(0)

using nlohmann::json;
using namespace bridge;

static void TestInputVectors()
{
	std::ifstream f(std::string(FIXTURES_DIR) + "/input-v1.json");
	CHECK(f.good());
	if(!f)
		return;
	json j = json::parse(f);
	CHECK(j["size"] == INPUT_V1_SIZE);
	for(const auto &c : j["cases"])
	{
		auto bytes = HexDecode(c["hex"].get<std::string>());
		CHECK(bytes && bytes->size() == INPUT_V1_SIZE);
		auto m = DecodeInputV1(bytes->data(), bytes->size());
		CHECK(m.has_value());
		if(!m)
			continue;
		const auto &s = c["state"];
		CHECK(m->seq == c["seq"].get<uint16_t>());
		CHECK(m->state.buttons == s["buttons"].get<uint32_t>());
		CHECK(m->state.l2_state == s["l2"].get<uint8_t>());
		CHECK(m->state.r2_state == s["r2"].get<uint8_t>());
		CHECK(m->state.left_x == s["leftX"].get<int16_t>());
		CHECK(m->state.left_y == s["leftY"].get<int16_t>());
		CHECK(m->state.right_x == s["rightX"].get<int16_t>());
		CHECK(m->state.right_y == s["rightY"].get<int16_t>());
		CHECK(m->state.touches[0].id == -1 && m->state.touches[1].id == -1);
		CHECK(m->state.accel_y == 1.0f); // zero motion keeps chiaki idle values

		// Encoding the decoded state with zero motion must give back the same bytes.
		ChiakiControllerState st = m->state;
		st.gyro_x = st.gyro_y = st.gyro_z = st.accel_x = st.accel_y = st.accel_z = 0;
		uint8_t out[INPUT_V1_SIZE];
		EncodeInputV1(m->seq, st, out);
		CHECK(HexEncode(out, INPUT_V1_SIZE) == c["hex"].get<std::string>());
	}

	uint8_t bad[INPUT_V1_SIZE] = {2};
	CHECK(!DecodeInputV1(bad, sizeof(bad)));      // unknown version
	CHECK(!DecodeInputV1(bad, 10));               // wrong size
}

static void TestSequencer()
{
	InputSequencer s;
	CHECK(s.Accept(10));
	CHECK(!s.Accept(10));
	CHECK(!s.Accept(9));
	CHECK(s.Accept(11));
	CHECK(s.Accept(65535) == false); // 65535 is "before" 11 in wrap-around order
	InputSequencer w;
	CHECK(w.Accept(65534));
	CHECK(w.Accept(65535));
	CHECK(w.Accept(0));
	CHECK(w.Accept(1));
	CHECK(!w.Accept(65535));
}

static void TestHexBase64()
{
	uint8_t d[] = {0x00, 0x01, 0xab, 0xff};
	CHECK(HexEncode(d, 4) == "0001abff");
	CHECK(HexDecode("0001ABff") == std::vector<uint8_t>(d, d + 4));
	CHECK(!HexDecode("abc"));
	CHECK(!HexDecode("zz"));
	uint8_t acc[] = {1, 2, 3, 4, 5, 6, 7, 8};
	std::string b = Base64Encode(acc, 8);
	CHECK(b == "AQIDBAUGBwg=");
	CHECK(Base64Decode(b) == std::vector<uint8_t>(acc, acc + 8));
	CHECK(!Base64Decode("A*=="));
	CHECK(Base64Encode((const uint8_t *)"ab", 2) == "YWI=");
	CHECK(Base64Encode((const uint8_t *)"abc", 3) == "YWJj");
}

static RegisteredHost SampleHost()
{
	RegisteredHost h;
	h.server_mac = {0x00, 0xe4, 0x21, 0x1a, 0xd3, 0x15};
	h.id = HexEncode(h.server_mac.data(), 6);
	h.nickname = "PS5-315";
	const char key[] = "1a2b3c4d";
	std::memset(h.regist_key.data(), 0, h.regist_key.size());
	std::memcpy(h.regist_key.data(), key, 8);
	for(size_t i = 0; i < h.morning.size(); i++)
		h.morning[i] = uint8_t(i * 7);
	h.last_address = "192.168.1.2";
	h.psn_account_id = std::array<uint8_t, 8>{1, 2, 3, 4, 5, 6, 7, 8};
	return h;
}

static void TestHostStore()
{
	RegisteredHost h = SampleHost();
	CHECK(h.WakeCredential() == 0x1a2b3c4dULL);
	auto j = HostToJson(h);
	CHECK(j["id"] == "00e4211ad315");
	CHECK(j["psnAccountId"] == "AQIDBAUGBwg=");
	auto back = HostFromJson(j);
	CHECK(back && back->regist_key == h.regist_key && back->morning == h.morning && back->last_address == h.last_address);
	CHECK(back && back->psn_account_id == h.psn_account_id);
	json broken = j;
	broken["registKey"] = "00";
	CHECK(!HostFromJson(broken));

	auto dir = std::filesystem::temp_directory_path() / "chiaki-web-bridge-test";
	std::filesystem::remove_all(dir);
	std::string path = (dir / "hosts.json").string();
	{
		HostStore s(path);
		CHECK(s.Load()); // missing file is fine
		s.Upsert(h);
		CHECK(s.AddManualAddress("192.168.1.2"));
		CHECK(!s.AddManualAddress("192.168.1.2"));
	}
	{
		HostStore s(path);
		CHECK(s.Load());
		CHECK(s.Hosts().size() == 1);
		CHECK(s.Find("00e4211ad315").has_value());
		CHECK(s.ManualAddresses().size() == 1); // CA-02.6: survives a restart
		CHECK(s.Remove("00e4211ad315"));
		CHECK(s.Hosts().empty());
	}
	std::filesystem::remove_all(dir);
}

static void TestSettings()
{
	StreamSettings s;
	CHECK(!SettingsFromJson(json{{"resolution", "1080p"}, {"fps", 30}, {"bitrateKbps", 15000}}, s));
	CHECK(s.resolution == "1080p" && s.fps == 30 && s.bitrate_kbps == 15000);
	auto p = s.VideoProfile();
	CHECK(p.width == 1920 && p.height == 1080 && p.max_fps == 30 && p.bitrate == 15000 && p.codec == CHIAKI_CODEC_H264);
	StreamSettings t = s;
	CHECK(SettingsFromJson(json{{"bitrateKbps", 1000}}, t).has_value()); // CA-06.3
	CHECK(SettingsFromJson(json{{"bitrateKbps", 60000}}, t).has_value());
	CHECK(SettingsFromJson(json{{"fps", 45}}, t).has_value());
	CHECK(SettingsFromJson(json{{"resolution", "4k"}}, t).has_value());
	CHECK(t.bitrate_kbps == 15000); // rejected payload leaves settings unchanged
	StreamSettings d;
	auto dp = d.VideoProfile();
	CHECK(dp.width == 1280 && dp.height == 720 && dp.max_fps == 60 && dp.bitrate > 0);
}

static void TestSettingsPerHost()
{
	auto dir = std::filesystem::temp_directory_path() / "chiaki-web-bridge-settings-test";
	std::filesystem::remove_all(dir);
	std::filesystem::create_directories(dir);
	const std::string path = (dir / "settings.json").string();
	{
		SettingsStore st(path);
		CHECK(st.Load());
		StreamSettings def;
		def.resolution = "540p";
		CHECK(st.Set(def));
		StreamSettings ps5 = def;
		ps5.resolution = "1080p";
		ps5.bitrate_kbps = 20000;
		CHECK(st.SetHost("AABBCC", ps5));
		CHECK(st.HasHost("AABBCC") && !st.HasHost("other"));
		CHECK(st.Get("AABBCC").resolution == "1080p");
		CHECK(st.Get("other").resolution == "540p"); // falls back to the defaults
	}
	{
		SettingsStore st(path); // persisted
		CHECK(st.Load());
		CHECK(st.Get().resolution == "540p");
		CHECK(st.Get("AABBCC").resolution == "1080p" && st.Get("AABBCC").bitrate_kbps == 20000);
		CHECK(st.ClearHost("AABBCC"));
		CHECK(!st.HasHost("AABBCC") && st.Get("AABBCC").resolution == "540p");
	}
	{
		SettingsStore st(path);
		CHECK(st.Load());
		CHECK(!st.HasHost("AABBCC"));
	}
	std::filesystem::remove_all(dir);
}

static void TestUsage()
{
	auto dir = std::filesystem::temp_directory_path() / "chiaki-web-bridge-usage-test";
	std::filesystem::remove_all(dir);
	std::filesystem::create_directories(dir);
	const std::string path = (dir / "usage.json").string();
	using namespace std::chrono;
	const auto t0 = system_clock::now();
	const std::string month = UsageStore::LocalMonth(t0);
	int64_t s1 = 0, s2 = 0;
	{
		UsageStore u(path);
		CHECK(u.Load());
		CHECK(u.Get("AA").sessions.empty());
		s1 = u.Record("AA", 150000000, t0, t0 + seconds(1200));
		s2 = u.Record("AA", 50000000, t0, t0 + seconds(60)); // same start: still a distinct id
		CHECK(s1 != s2);
		CHECK(u.Record("BB", 1000, t0, t0 + seconds(1)) != 0);
		CHECK(u.Tag("AA", s1, "mobile"));
		CHECK(!u.Tag("AA", s2, "lte"));      // only wifi | mobile
		CHECK(!u.Tag("AA", 12345, "wifi"));  // unknown session
	}
	{
		UsageStore u(path); // persisted
		CHECK(u.Load());
		HostUsage a = u.Get("AA");
		CHECK(a.sessions.size() == 2 && a.sessions[0].network == "mobile" && a.sessions[1].network.empty());
		CHECK(a.sessions[0].seconds == 1200 && a.sessions[0].month == month);
		auto j = UsageToJson(a, month);
		CHECK(j["total"]["bytes"] == 200000000 && j["total"]["mobile"] == 150000000 && j["total"]["unknown"] == 50000000);
		CHECK(j["thisMonth"]["sessions"] == 2);
		CHECK(UsageToJson(a, "1999-01")["thisMonth"]["bytes"] == 0);
		CHECK(j["history"].size() == 2 && j["history"][0]["id"] == s2 && j["history"][0]["network"].is_null()); // newest first
		CHECK(u.Tag("AA", s2, "wifi"));
		CHECK(UsageToJson(u.Get("AA"), month)["total"]["wifi"] == 50000000);
		CHECK(u.Reset("AA"));
		CHECK(u.Get("AA").sessions.empty() && !u.Get("AA").since.empty());
		CHECK(u.Remove("BB"));
		CHECK(u.Get("BB").sessions.empty());
	}
	CHECK(kMediaPacketOverhead > 0 && kDataPacketOverhead > kMediaPacketOverhead);
	std::filesystem::remove_all(dir);
}

static void TestH264()
{
	// AUD-less IDR access unit: SPS (High 4.2), PPS, IDR slice
	std::vector<uint8_t> au = {0, 0, 0, 1, 0x67, 0x64, 0x00, 0x2a, 0xac, 0, 0, 1, 0x68, 0xee, 0x3c, 0x80, 0, 0, 0, 1, 0x65, 0x88, 0x84};
	auto nals = h264::SplitAnnexB(au.data(), au.size());
	CHECK(nals.size() == 3);
	CHECK(nals.size() == 3 && nals[0].Type() == h264::NAL_SPS && nals[1].Type() == h264::NAL_PPS && nals[2].Type() == h264::NAL_IDR);
	CHECK(nals.size() == 3 && nals[0].size == 5 && nals[1].size == 4 && nals[2].size == 3);
	CHECK(h264::ProfileLevelId(nals[0]) == std::string("64002a"));

	h264::ParameterSetCache cache;
	bool key = false;
	auto out = cache.Process(au.data(), au.size(), &key);
	CHECK(key && out == au);
	CHECK(cache.ProfileLevel() == std::string("64002a"));
	// A later IDR without parameter sets gets them prepended.
	std::vector<uint8_t> idr = {0, 0, 0, 1, 0x65, 0x11};
	out = cache.Process(idr.data(), idr.size(), &key);
	CHECK(key);
	auto on = h264::SplitAnnexB(out.data(), out.size());
	CHECK(on.size() == 3 && on[0].Type() == h264::NAL_SPS && on[1].Type() == h264::NAL_PPS && on[2].Type() == h264::NAL_IDR);
	// P-frames pass through untouched.
	std::vector<uint8_t> p = {0, 0, 0, 1, 0x41, 0x9a};
	out = cache.Process(p.data(), p.size(), &key);
	CHECK(!key && out == p);
}

static void TestTailscalePath()
{
	json status = json::parse(R"({
		"Self": {"TailscaleIPs": ["100.75.89.61", "fd7a::1"]},
		"Peer": {
			"k1": {"TailscaleIPs": ["100.81.155.58"], "CurAddr": "191.1.2.3:41641", "Relay": "mia"},
			"k2": {"TailscaleIPs": ["100.66.221.98"], "CurAddr": "", "Relay": "mia"}
		}})");
	CHECK(TailscalePathFromStatus(status, "100.81.155.58") == "direct");
	CHECK(TailscalePathFromStatus(status, "100.66.221.98") == "derp:mia");
	CHECK(TailscalePathFromStatus(status, "100.75.89.61") == "local");
	CHECK(TailscalePathFromStatus(status, "100.1.1.1") == "unknown");
	CHECK(TailscalePathFromStatus(json::object(), "100.1.1.1") == "unknown");
}

static void TestQtByteArray()
{
	std::u16string s = u"@ByteArray(";
	s += char16_t(0x00); s += char16_t(0xe4); s += char16_t(0x21); s += u')';
	auto v = DecodeQtByteArray(s);
	CHECK(v && *v == std::vector<uint8_t>({0x00, 0xe4, 0x21}));
	CHECK(!DecodeQtByteArray(u"plain"));
	CHECK(!DecodeQtByteArray(u"@ByteArray(Ā)"));
}

static void TestHostList()
{
	RegisteredHost reg = SampleHost();
	DiscoveredHost d{"00e4211ad315", "PS5-315", "192.168.1.2", "standby", true, ""};
	auto list = BuildHostList({d}, {reg}, {"192.168.1.2"});
	CHECK(list.size() == 1 && list[0]["registered"] == true && list[0]["state"] == "standby" && list[0]["manual"] == true);
	// FS-02 A2: registered but silent → unknown with last address.
	auto silent = BuildHostList({}, {reg}, {});
	CHECK(silent.size() == 1 && silent[0]["state"] == "unknown" && silent[0]["address"] == "192.168.1.2");
	// No secrets leak into the browser-facing list (CA-01.4).
	CHECK(silent.dump().find("registKey") == std::string::npos && silent.dump().find("morning") == std::string::npos);
}

static std::vector<uint8_t> HapticPacket(int16_t l, int16_t r, size_t frames = 30)
{
	std::vector<uint8_t> b(frames * 4);
	for(size_t i = 0; i < frames; i++)
	{
		int16_t a = (i % 2) ? l : static_cast<int16_t>(-l), c = (i % 2) ? r : static_cast<int16_t>(-r);
		std::memcpy(&b[i * 4], &a, 2);
		std::memcpy(&b[i * 4 + 2], &c, 2);
	}
	return b;
}

static void TestHaptics()
{
	bridge::HapticsRumble h;
	auto loud = HapticPacket(8000, 2000), quiet = HapticPacket(10, 10);
	CHECK(!h.Push(loud.data(), loud.size()));
	CHECK(!h.Push(loud.data(), loud.size()));
	auto lv = h.Push(loud.data(), loud.size()); // third packet: one level
	CHECK(lv && lv->left == 62 && lv->right == 15); // 8000*2/256, 2000*2/256
	for(int i = 0; i < 2; i++) CHECK(!h.Push(loud.data(), loud.size()));
	CHECK(!h.Push(loud.data(), loud.size())); // unchanged: nothing sent
	for(int i = 0; i < 2; i++) h.Push(quiet.data(), quiet.size());
	auto off = h.Push(quiet.data(), quiet.size()); // below the threshold: stop
	CHECK(off && off->left == 0 && off->right == 0);
	h.SetMultiplier(0.5f);
	for(int i = 0; i < 2; i++) h.Push(loud.data(), loud.size());
	auto half = h.Push(loud.data(), loud.size());
	CHECK(half && half->left == 31);
	CHECK(!h.Push(loud.data(), 3)); // malformed size ignored
	auto huge = HapticPacket(32767, 32767);
	h.SetMultiplier(1.0f);
	for(int i = 0; i < 2; i++) h.Push(huge.data(), huge.size());
	auto max = h.Push(huge.data(), huge.size());
	CHECK(max && max->left == 255 && max->right == 255);
}

static void TestLatencyMode()
{
	bridge::StreamSettings s;
	CHECK(s.latency_mode == "balanced");
	CHECK(!bridge::SettingsFromJson(json{{"latencyMode", "low"}}, s));
	CHECK(s.latency_mode == "low");
	CHECK(!bridge::SettingsFromJson(json{{"latencyMode", "smooth"}}, s));
	CHECK(s.latency_mode == "smooth");
	CHECK(bridge::SettingsFromJson(json{{"latencyMode", "fast"}}, s).has_value());
	CHECK(s.latency_mode == "smooth");
	CHECK(bridge::SettingsToJson(s)["latencyMode"] == "smooth");
	CHECK(!bridge::SettingsFromJson(json{{"latencyMode", "balanced"}}, s));
	CHECK(s.latency_mode == "balanced");
}

static void TestConnectionModes()
{
	std::string err;
	auto ts = PlanConnection("tailscale", "100.1.2.3", "100.1.2.3", "192.168.1.3", &err);
	CHECK(ts && ts->bind_ip == "100.1.2.3" && ts->allowed_ips.empty());
	auto lan = PlanConnection("lan", "100.1.2.3", "100.1.2.3", "192.168.1.3", &err);
	CHECK(lan && lan->bind_ip == "192.168.1.3" && lan->allowed_ips.size() == 1);
	auto au = PlanConnection("auto", "100.1.2.3", "100.1.2.3", "192.168.1.3", &err);
	CHECK(au && au->bind_ip.empty() && au->allowed_ips.size() == 2);
	auto au_no_lan = PlanConnection("auto", "100.1.2.3", "100.1.2.3", "", &err);
	CHECK(au_no_lan && au_no_lan->bind_ip == "100.1.2.3");
	CHECK(!PlanConnection("lan", "100.1.2.3", "100.1.2.3", "", &err) && !err.empty());
	auto inet = PlanConnection("internet", "100.1.2.3", "100.1.2.3", "192.168.1.3", &err);
	CHECK(inet && inet->bind_ip.empty() && inet->allowed_ips.empty());
	const std::string c = "candidate:1 1 UDP 2122317823 192.168.1.3 50001 typ host";
	CHECK(CandidateAddress(c) == "192.168.1.3");
	CHECK(CandidateAllowed(c, {"192.168.1.3"}));
	CHECK(!CandidateAllowed(c, {"100.1.2.3"}));
	CHECK(CandidateAllowed(c, {}));
	CHECK(ConnectionOf("192.168.1.3", "192.168.1.3") == "lan");
	CHECK(ConnectionOf("100.1.2.3", "192.168.1.3") == "tailscale");
	StreamSettings s;
	CHECK(s.connection_mode == "auto");
	CHECK(!SettingsFromJson({{"connectionMode", "lan"}}, s) && s.connection_mode == "lan");
	CHECK(SettingsFromJson({{"connectionMode", "wifi"}}, s).has_value());
}

static void TestPsn()
{
	const std::string base = "https://remoteplay.dl.playstation.net/remoteplay/redirect?";
	CHECK(PsnCodeFromRedirect(base + "code=v3.AbC-_9&cid=x") == std::optional<std::string>("v3.AbC-_9"));
	CHECK(PsnCodeFromRedirect(base + "cid=x&code=abc#frag") == std::optional<std::string>("abc"));
	CHECK(!PsnCodeFromRedirect(base + "cid=x"));
	CHECK(!PsnCodeFromRedirect("https://evil.example/remoteplay/redirect?code=abc"));
	CHECK(!PsnCodeFromRedirect("https://remoteplay.dl.playstation.net.evil.example/remoteplay/redirect?code=abc"));
	CHECK(!PsnCodeFromRedirect(base + "code=a%20b"));
	// user_id 1 -> 8 little-endian bytes 01 00 .. 00
	CHECK(PsnAccountIdFromUserId("1") == std::optional<std::string>("AQAAAAAAAAA="));
	CHECK(!PsnAccountIdFromUserId("12a"));
	CHECK(!PsnAccountIdFromUserId(""));
	PsnTokens t{"a", "r", 123, "AQAAAAAAAAA="};
	auto back = PsnTokensFromJson(PsnTokensToJson(t));
	CHECK(back && back->refresh_token == "r" && back->expires_at == 123 && back->account_id == t.account_id);
	CHECK(!PsnTokensFromJson(json::object()));
	const std::string url = PsnLoginUrl();
	CHECK(url.rfind("https://auth.api.sonyentertainmentnetwork.com/2.0/oauth/authorize?", 0) == 0);
	CHECK(url.find("client_id=ba495a24-818c-472b-b12d-ff231c1b5745") != std::string::npos);
	CHECK(url.find("&duid=") != std::string::npos);
	StreamSettings s;
	CHECK(!SettingsFromJson({{"portGuessing", true}}, s) && s.port_guessing);
	CHECK(SettingsFromJson({{"portGuessing", "yes"}}, s).has_value());
}

static void TestAudioDcFrame()
{
	const uint8_t opus[] = {0xfc, 0xff, 0xfe};
	auto f = EncodeAudioDcFrame(0x1234, 0x0a0b0c0d, opus, sizeof(opus));
	CHECK(f.size() == kAudioDcHeader + 3);
	CHECK(f[0] == 1 && f[1] == 0);
	CHECK(f[2] == 0x34 && f[3] == 0x12);
	CHECK(f[4] == 0x0d && f[5] == 0x0c && f[6] == 0x0b && f[7] == 0x0a);
	CHECK(f[8] == 0xfc && f[10] == 0xfe);
}

static void TestInputV2()
{
	ChiakiControllerState s;
	chiaki_controller_state_set_idle(&s);
	s.buttons = CHIAKI_CONTROLLER_BUTTON_CROSS;
	s.gyro_z = 0.5f;
	s.orient_w = 0.25f;
	s.orient_x = -1.0f;
	uint8_t buf[INPUT_V2_SIZE];
	EncodeInputV2(9, s, buf);
	CHECK(buf[0] == 2);
	auto m = DecodeInput(buf, sizeof(buf));
	CHECK(m && m->seq == 9 && m->state.buttons == CHIAKI_CONTROLLER_BUTTON_CROSS);
	CHECK(m && m->state.gyro_z == 0.5f && m->state.orient_w == 0.25f && m->state.orient_x == -1.0f && m->state.accel_y == s.accel_y);
	uint8_t v1[INPUT_V1_SIZE];
	EncodeInputV1(3, s, v1);
	CHECK(DecodeInput(v1, sizeof(v1)) && DecodeInput(v1, sizeof(v1))->seq == 3);
	CHECK(!DecodeInput(buf, 60));
}

static void TestNativeEvents()
{
	ChiakiEvent e = {};
	e.type = CHIAKI_EVENT_TRIGGER_EFFECTS;
	e.trigger_effects.type_left = 0x26;
	e.trigger_effects.type_right = 0x21;
	e.trigger_effects.left[0] = 7;
	e.trigger_effects.right[9] = 200;
	auto j = bridge::NativeEventJson(e);
	CHECK(j && (*j)["event"] == "trigger_effects" && (*j)["typeLeft"] == 0x26 && (*j)["left"][0] == 7 && (*j)["right"][9] == 200);
	e = {};
	e.type = CHIAKI_EVENT_LED_COLOR;
	e.led_state[0] = 1; e.led_state[1] = 2; e.led_state[2] = 3;
	j = bridge::NativeEventJson(e);
	CHECK(j && (*j)["rgb"][2] == 3);
	e = {};
	e.type = CHIAKI_EVENT_RUMBLE;
	CHECK(!bridge::NativeEventJson(e));
	auto f = bridge::EncodeAudioDcFrame(5, 0, reinterpret_cast<const uint8_t *>("ab"), 2, bridge::kHapticsDcVersion);
	CHECK(f[0] == 2 && f[2] == 5 && f[8] == 'a');
}

static void TestFrameClock()
{
	auto same = [](double a, double b) { return std::fabs(a - b) < 0.001; };
	FrameClock c(60);
	CHECK(same(c.Next(10.0, 0), 10.0));
	// Jittery arrivals get even stamps.
	CHECK(same(c.Next(10.020, 0), 10.0 + 1.0 / 60));
	CHECK(same(c.Next(10.030, 0), 10.0 + 2.0 / 60));
	// Two lost frames advance the position.
	CHECK(same(c.Next(10.083, 2), 10.0 + 5.0 / 60));
	CHECK(c.Resyncs() == 0);
	// A stall far beyond the drift limit re-anchors at arrival.
	CHECK(same(c.Next(11.0, 0), 11.0));
	CHECK(c.Resyncs() == 1);
	// Arrival far behind the position (more frames than fps): re-anchor, never backwards.
	double prev = c.Next(11.0 + 1.0 / 60, 0);
	double t = c.Next(11.0 + 1.0 / 60 - 0.2, 100);
	CHECK(t > prev);
	// A clock 0.1% slow never resyncs: the anchor follows it.
	FrameClock d(60);
	uint64_t before = d.Resyncs();
	double last = 0, maxdev = 0;
	for(int i = 0; i < 60 * 120; i++)
	{
		double arrival = 5.0 + i * (1.001 / 60) + ((i % 3) - 1) * 0.003;
		last = d.Next(arrival, 0);
		maxdev = std::fmax(maxdev, std::fabs(last - arrival));
	}
	CHECK(d.Resyncs() == before);
	CHECK(maxdev < 0.01);
}

int main()
{
	struct { const char *name; void (*fn)(); } tests[] = {
		{"input_vectors", TestInputVectors},
		{"input_sequencer", TestSequencer},
		{"hex_base64", TestHexBase64},
		{"host_store", TestHostStore},
		{"settings", TestSettings},
		{"settings_per_host", TestSettingsPerHost},
		{"usage", TestUsage},
		{"haptics", TestHaptics},
		{"latency_mode", TestLatencyMode},
		{"audio_dc_frame", TestAudioDcFrame},
		{"frame_clock", TestFrameClock},
		{"native_events", TestNativeEvents},
		{"input_v2", TestInputV2},
		{"connection_modes", TestConnectionModes},
		{"psn", TestPsn},
		{"h264", TestH264},
		{"tailscale_path", TestTailscalePath},
		{"qt_bytearray", TestQtByteArray},
		{"host_list", TestHostList},
	};
	for(auto &t : tests)
	{
		int before = g_failed;
		t.fn();
		std::printf("%-18s %s\n", t.name, g_failed == before ? "ok" : "FAILED");
	}
	std::printf("%d checks, %d failed\n", g_checks, g_failed);
	return g_failed ? 1 : 0;
}
