// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
import { looksLikePsnRedirect } from './components/PsnAccount';
import { parseAudioDcFrame, seqNewer } from './rtc/DcAudioPlayer';
import { describe, expect, it } from 'vitest';
import { isIPv4, isValidPin, isValidPsnAccountId, validateBitrate } from './validation';
import { DEFAULT_PREFS, loadPrefs, savePrefs } from './prefs';
import { describeConnection, describePath } from './components/StatsOverlay';
import { AUTO_BITRATE, bitrateWarning, describeQuality, draftFrom } from './components/StreamSettingsFields';
import { scaleRumble } from './input/GamepadPoller';
import { jitterTargetMs, latencyModeFromOffer, offersZeroPlayoutDelay, SMOOTH_JITTER_TARGET_MS } from './rtc/StreamPeer';

describe('validation', () => {
  it('IPv4', () => {
    expect(isIPv4('192.168.1.2')).toBe(true);
    expect(isIPv4(' 10.0.0.1 ')).toBe(true);
    expect(isIPv4('256.1.1.1')).toBe(false);
    expect(isIPv4('192.168.1')).toBe(false);
    expect(isIPv4('ps5.local')).toBe(false);
  });
  it('PIN has 8 digits', () => {
    expect(isValidPin('12345678')).toBe(true);
    expect(isValidPin('1234567')).toBe(false);
    expect(isValidPin('1234567a')).toBe(false);
  });
  it('PSN account id is base64 of 8 bytes (FS-03 A3)', () => {
    expect(isValidPsnAccountId('AQIDBAUGBwg=')).toBe(true);
    expect(isValidPsnAccountId('AQIDBAUGBw==')).toBe(false); // 7 bytes
    expect(isValidPsnAccountId('not base64!')).toBe(false);
    expect(isValidPsnAccountId('')).toBe(false);
  });
  it('bitrate range (CA-06.3)', () => {
    expect(validateBitrate(false, 0)).toBeNull();
    expect(validateBitrate(true, 15000)).toBeNull();
    expect(validateBitrate(true, 1999)).not.toBeNull();
    expect(validateBitrate(true, 50001)).not.toBeNull();
    expect(validateBitrate(true, 2500.5)).not.toBeNull();
  });
});

describe('prefs (FS-06 R1)', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  it('round-trips and clamps the dead zone', () => {
    const s = mem();
    expect(loadPrefs(s)).toEqual(DEFAULT_PREFS);
    savePrefs({ deadzone: 0.5, showStatsOnStart: true, inputMode: 'keyboard', vibration: 'strong', stats: ['rtt', 'fps'], smoothMarginMs: 150 }, s);
    expect(loadPrefs(s)).toEqual({ deadzone: 0.3, showStatsOnStart: true, inputMode: 'keyboard', vibration: 'strong', stats: ['fps', 'rtt'], smoothMarginMs: 150 });
  });
  it('defaults the input mode to the gamepad and ignores unknown values', () => {
    const s = mem();
    s.setItem('chiaki-web.prefs.v1', JSON.stringify({ inputMode: 'joystick' }));
    expect(loadPrefs(s).inputMode).toBe('gamepad');
  });
  it('survives garbage', () => {
    const s = mem();
    s.setItem('chiaki-web.prefs.v1', JSON.stringify({ stats: ['fps', 'nope'] }));
    expect(loadPrefs(s).stats).toEqual(['fps']);
    s.setItem('chiaki-web.prefs.v1', '{oops');
    expect(loadPrefs(s)).toEqual(DEFAULT_PREFS);
  });
});

describe('Tailscale path label (FS-04 R4)', () => {
  it('flags DERP as relay', () => {
    expect(describePath('direct')).toEqual({ label: 'directa', relay: false });
    expect(describePath('derp:mia')).toEqual({ label: 'relé DERP (mia)', relay: true });
    expect(describePath(undefined).relay).toBe(false);
  });
});

describe('bitrate clarity (FS-06 R6, CA-06.9)', () => {
  it('starts the manual value at the automatic one for the resolution', () => {
    const d = draftFrom({ resolution: '1080p', fps: 60, bitrateKbps: 0, latencyMode: 'low' });
    expect(d.manual).toBe(false);
    expect(d.bitrate).toBe(15000);
    expect(AUTO_BITRATE['720p']).toBe(10000);
  });
  it('warns when the manual maximum is below the automatic one (CA-06.10)', () => {
    const d = draftFrom({ resolution: '1080p', fps: 60, bitrateKbps: 10000, latencyMode: 'low' });
    expect(bitrateWarning(d)).toMatch(/Menos que el automático para 1080p/);
    expect(bitrateWarning({ ...d, bitrate: 20000 })).toBeNull();
    expect(bitrateWarning({ ...d, manual: false })).toBeNull();
  });
  it('describes the quality with the maximum and the priority', () => {
    expect(describeQuality({ resolution: '1080p', fps: 60, bitrateKbps: 0, latencyMode: 'low' })).toContain('15.000');
    expect(describeQuality({ resolution: '720p', fps: 30, bitrateKbps: 8000, latencyMode: 'smooth' })).toContain('fluidez');
  });
  it('fills a missing latencyMode from older bridges', () => {
    const d = draftFrom({ resolution: '720p', fps: 60, bitrateKbps: 0 } as never);
    expect(d.settings.latencyMode).toBe('balanced');
  });
});

describe('vibration (FS-05 R4, CA-05.10)', () => {
  it('scales and clamps by the local intensity', () => {
    expect(scaleRumble(255, 'normal')).toBe(1);
    expect(scaleRumble(128, 'off')).toBe(0);
    expect(scaleRumble(102, 'weak')).toBeCloseTo(0.2);
    expect(scaleRumble(200, 'strong')).toBe(1);
  });
});

describe('latency mode (TS-13)', () => {
  it('detects the playout-delay offer', () => {
    expect(offersZeroPlayoutDelay('m=video 9 UDP/TLS/RTP/SAVPF 96\r\na=extmap:6 http://www.webrtc.org/experiments/rtp-hdrext/playout-delay\r\n')).toBe(true);
    expect(offersZeroPlayoutDelay('m=video 9 UDP/TLS/RTP/SAVPF 96\r\n')).toBe(false);
  });
  it('reads the priority from the offer', () => {
    const v = 'm=video 9 UDP/TLS/RTP/SAVPF 96\r\n';
    const pd = 'a=extmap:6 http://www.webrtc.org/experiments/rtp-hdrext/playout-delay\r\n';
    expect(latencyModeFromOffer(v + pd + 'a=x-chiaki-latency-mode:low\r\n')).toBe('low');
    expect(latencyModeFromOffer(v + 'a=x-chiaki-latency-mode:balanced\r\n')).toBe('balanced');
    expect(latencyModeFromOffer(v + 'a=x-chiaki-latency-mode:smooth\r\n')).toBe('smooth');
    expect(latencyModeFromOffer(v + pd)).toBe('low'); // older bridge
    expect(latencyModeFromOffer(v)).toBe('balanced');
  });
  it('only "Fluidez" adds a margin to the browser buffer', () => {
    expect(jitterTargetMs('low')).toBe(0);
    expect(jitterTargetMs('balanced')).toBe(0);
    expect(jitterTargetMs('smooth')).toBe(SMOOTH_JITTER_TARGET_MS);
    expect(jitterTargetMs('smooth', 150)).toBe(150);
    expect(jitterTargetMs('low', 150)).toBe(0);
  });
});

describe('audio over the DataChannel (TS-13)', () => {
  it('parses the 8-byte header and the Opus payload', () => {
    const b = new Uint8Array([1, 0, 0x34, 0x12, 0x0d, 0x0c, 0x0b, 0x0a, 0xfc, 0xff]).buffer;
    const f = parseAudioDcFrame(b)!;
    expect(f.seq).toBe(0x1234);
    expect(f.ts).toBe(0x0a0b0c0d);
    expect([...f.opus]).toEqual([0xfc, 0xff]);
    expect(parseAudioDcFrame(new Uint8Array([2, 0, 0, 0, 0, 0, 0, 0, 1]).buffer)).toBeNull();
    expect(parseAudioDcFrame(new Uint8Array(8).buffer)).toBeNull();
  });

  it('orders sequence numbers across the 16-bit wrap', () => {
    expect(seqNewer(5, 4)).toBe(true);
    expect(seqNewer(4, 5)).toBe(false);
    expect(seqNewer(4, 4)).toBe(false);
    expect(seqNewer(0, 0xffff)).toBe(true);
    expect(seqNewer(0xffff, 0)).toBe(false);
  });
});

describe('connection modes (FS-17, TS-19)', () => {
  const base = { type: 'stats' as const, fps: 60, bitrateKbps: 1, framesLost: 0, width: 1, height: 1 };
  it('labels the path in use', () => {
    expect(describeConnection({ ...base, tsPath: 'direct', connection: 'lan' })).toEqual({ label: 'LAN (red de casa, sin Tailscale)', relay: false });
    expect(describeConnection({ ...base, tsPath: 'derp:mia', connection: 'tailscale' }).relay).toBe(true);
    expect(describeConnection({ ...base, tsPath: 'direct' }).label).toBe('Tailscale · ruta directa');
    expect(describeConnection(null).label).toBe('Tailscale · ruta desconocida');
  });
  it('defaults to automatic for older settings', () => {
    expect(draftFrom({ resolution: '720p', fps: 60, bitrateKbps: 0, latencyMode: 'balanced' }).settings.connectionMode).toBe('auto');
  });
});

describe('PlayStation sign-in (FS-07)', () => {
  it('accepts only Sony redirect addresses with a code', () => {
    expect(looksLikePsnRedirect('https://remoteplay.dl.playstation.net/remoteplay/redirect?code=v3.abc&cid=1')).toBe(true);
    expect(looksLikePsnRedirect('  https://remoteplay.dl.playstation.net/remoteplay/redirect?cid=1&code=x ')).toBe(true);
    expect(looksLikePsnRedirect('https://remoteplay.dl.playstation.net/remoteplay/redirect?cid=1')).toBe(false);
    expect(looksLikePsnRedirect('https://evil.example/remoteplay/redirect?code=x')).toBe(false);
  });
});

describe('history grouped by day', () => {
  it('labels today and yesterday and keeps the order', async () => {
    const { groupByDay } = await import('./views/HostHistoryView');
    const now = new Date(2026, 10, 29, 22, 0);
    const s = (id: number, d: Date) => ({ id, startedAt: d.toISOString(), seconds: 60, bytes: 1, network: null });
    const g = groupByDay([s(3, new Date(2026, 10, 29, 21)), s(2, new Date(2026, 10, 29, 9)), s(1, new Date(2026, 10, 28, 20))] as never, now);
    expect(g.map((x) => [x.day, x.sessions.map((y) => y.id)])).toEqual([
      ['Hoy', [3, 2]],
      ['Ayer', [1]],
    ]);
  });
});

describe('prefs per console', () => {
  it('keeps each console apart and starts from the old app-wide prefs', async () => {
    const { loadPrefs, savePrefs } = await import('./prefs');
    const m = new Map<string, string>();
    const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    savePrefs({ ...loadPrefs(s), vibration: 'weak' }, s);
    expect(loadPrefs(s, 'ps5-a').vibration).toBe('weak');
    savePrefs({ ...loadPrefs(s, 'ps5-a'), vibration: 'strong' }, s, 'ps5-a');
    expect(loadPrefs(s, 'ps5-a').vibration).toBe('strong');
    expect(loadPrefs(s, 'ps5-b').vibration).toBe('weak');
  });
});

describe('hitch meter', () => {
  it('counts a gap of 3+ frame times as a hitch', async () => {
    const { isHitch } = await import('./rtc/hitchMeter');
    expect(isHitch(17, 60)).toBe(false);
    expect(isHitch(33, 60)).toBe(false);
    expect(isHitch(50, 60)).toBe(true);
    expect(isHitch(67, 30)).toBe(false);
    expect(isHitch(100, 30)).toBe(true);
  });
});
