// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Browser-side preferences (FS-06 R1), per console: dead zone, vibration, stat badges and input mode live in localStorage.

import { DEFAULT_DEADZONE } from './input/mapping';

/** Which device drives the console: only the gamepad, only the keyboard (TS-05), or the on-screen touch controls (FS-05 R5). */
export type InputMode = 'gamepad' | 'keyboard' | 'touch';
export const INPUT_MODES: readonly InputMode[] = ['gamepad', 'keyboard', 'touch'];

/** Local vibration scale (FS-05 R4). */
export type Vibration = 'off' | 'weak' | 'normal' | 'strong';
export const VIBRATION_SCALE: Readonly<Record<Vibration, number>> = { off: 0, weak: 0.5, normal: 1, strong: 2 };
const isVibration = (v: unknown): v is Vibration => typeof v === 'string' && v in VIBRATION_SCALE;

/** Badges of the stream stats (FS-04): the user picks which ones show. */
export type StatKey = 'resolution' | 'fps' | 'hitches' | 'bitrate' | 'latency' | 'rtt' | 'loss' | 'jitter' | 'decode' | 'audio' | 'data' | 'connection';
export const STAT_KEYS: readonly StatKey[] = ['resolution', 'fps', 'hitches', 'bitrate', 'latency', 'rtt', 'loss', 'jitter', 'decode', 'audio', 'data', 'connection'];
export const DEFAULT_STATS: readonly StatKey[] = ['fps', 'hitches', 'latency', 'bitrate', 'connection'];

/** "Fluidez" margins the user can pick, ms (TS-13 §6). */
export const SMOOTH_MARGINS: readonly number[] = [60, 80, 100, 150, 250];

export interface LocalPrefs {
  deadzone: number; // 0..0.30
  showStatsOnStart: boolean;
  inputMode: InputMode;
  vibration: Vibration;
  stats: StatKey[];
  smoothMarginMs: number;
}

function cleanStats(v: unknown): StatKey[] {
  if (!Array.isArray(v)) return [...DEFAULT_STATS];
  return STAT_KEYS.filter((k) => v.includes(k));
}

const KEY = 'chiaki-web.prefs.v1';
export const DEFAULT_PREFS: LocalPrefs = { deadzone: DEFAULT_DEADZONE, showStatsOnStart: false, inputMode: 'gamepad', vibration: 'normal', stats: [...DEFAULT_STATS], smoothMarginMs: 60 };

export function clampDeadzone(v: number): number {
  return Number.isFinite(v) ? Math.min(0.3, Math.max(0, v)) : DEFAULT_DEADZONE;
}

/** Each console keeps its own device prefs; one never saved starts from the old app-wide ones. */
const keyFor = (hostId?: string) => (hostId ? `${KEY}:${hostId}` : KEY);

export function loadPrefs(storage: Pick<Storage, 'getItem'> = localStorage, hostId?: string): LocalPrefs {
  try {
    const raw = JSON.parse(storage.getItem(keyFor(hostId)) ?? storage.getItem(KEY) ?? '{}') as Partial<LocalPrefs>;
    return {
      deadzone: clampDeadzone(typeof raw.deadzone === 'number' ? raw.deadzone : DEFAULT_PREFS.deadzone),
      showStatsOnStart: typeof raw.showStatsOnStart === 'boolean' ? raw.showStatsOnStart : DEFAULT_PREFS.showStatsOnStart,
      inputMode: INPUT_MODES.includes(raw.inputMode as InputMode) ? (raw.inputMode as InputMode) : DEFAULT_PREFS.inputMode,
      vibration: isVibration(raw.vibration) ? raw.vibration : DEFAULT_PREFS.vibration,
      stats: cleanStats(raw.stats),
      smoothMarginMs: SMOOTH_MARGINS.includes(raw.smoothMarginMs as number) ? (raw.smoothMarginMs as number) : 60,
    };
  } catch {
    return { ...DEFAULT_PREFS, stats: [...DEFAULT_STATS] };
  }
}

export function savePrefs(p: LocalPrefs, storage: Pick<Storage, 'setItem'> = localStorage, hostId?: string) {
  storage.setItem(keyFor(hostId), JSON.stringify({ deadzone: clampDeadzone(p.deadzone), showStatsOnStart: p.showStatsOnStart, inputMode: p.inputMode, vibration: p.vibration, stats: cleanStats(p.stats), smoothMarginMs: p.smoothMarginMs }));
}
