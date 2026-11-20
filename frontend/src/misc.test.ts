// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
import { describe, expect, it } from 'vitest';
import { isIPv4, isValidPin, isValidPsnAccountId, validateBitrate } from './validation';
import { DEFAULT_PREFS, loadPrefs, savePrefs } from './prefs';
import { describePath } from './components/StatsOverlay';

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
    savePrefs({ deadzone: 0.5, showStatsOnStart: true, inputMode: 'keyboard' }, s);
    expect(loadPrefs(s)).toEqual({ deadzone: 0.3, showStatsOnStart: true, inputMode: 'keyboard' });
  });
  it('defaults the input mode to the gamepad and ignores unknown values', () => {
    const s = mem();
    s.setItem('chiaki-web.prefs.v1', JSON.stringify({ inputMode: 'joystick' }));
    expect(loadPrefs(s).inputMode).toBe('gamepad');
  });
  it('survives garbage', () => {
    const s = mem();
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
