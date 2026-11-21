// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Browser-side preferences (FS-06 R1): dead zone, stats overlay and input mode live in localStorage.

import { DEFAULT_DEADZONE } from './input/mapping';

/** Which device drives the console: only the gamepad, only the keyboard (TS-05), or the on-screen touch controls (FS-05 R5). */
export type InputMode = 'gamepad' | 'keyboard' | 'touch';
export const INPUT_MODES: readonly InputMode[] = ['gamepad', 'keyboard', 'touch'];

/** Local vibration scale (FS-05 R4). */
export type Vibration = 'off' | 'weak' | 'normal' | 'strong';
export const VIBRATION_SCALE: Readonly<Record<Vibration, number>> = { off: 0, weak: 0.5, normal: 1, strong: 2 };
const isVibration = (v: unknown): v is Vibration => typeof v === 'string' && v in VIBRATION_SCALE;

export interface LocalPrefs {
  deadzone: number; // 0..0.30
  showStatsOnStart: boolean;
  inputMode: InputMode;
  vibration: Vibration;
}

const KEY = 'chiaki-web.prefs.v1';
export const DEFAULT_PREFS: LocalPrefs = { deadzone: DEFAULT_DEADZONE, showStatsOnStart: false, inputMode: 'gamepad', vibration: 'normal' };

export function clampDeadzone(v: number): number {
  return Number.isFinite(v) ? Math.min(0.3, Math.max(0, v)) : DEFAULT_DEADZONE;
}

export function loadPrefs(storage: Pick<Storage, 'getItem'> = localStorage): LocalPrefs {
  try {
    const raw = JSON.parse(storage.getItem(KEY) ?? '{}') as Partial<LocalPrefs>;
    return {
      deadzone: clampDeadzone(typeof raw.deadzone === 'number' ? raw.deadzone : DEFAULT_PREFS.deadzone),
      showStatsOnStart: typeof raw.showStatsOnStart === 'boolean' ? raw.showStatsOnStart : DEFAULT_PREFS.showStatsOnStart,
      inputMode: INPUT_MODES.includes(raw.inputMode as InputMode) ? (raw.inputMode as InputMode) : DEFAULT_PREFS.inputMode,
      vibration: isVibration(raw.vibration) ? raw.vibration : DEFAULT_PREFS.vibration,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(p: LocalPrefs, storage: Pick<Storage, 'setItem'> = localStorage) {
  storage.setItem(KEY, JSON.stringify({ deadzone: clampDeadzone(p.deadzone), showStatsOnStart: p.showStatsOnStart, inputMode: p.inputMode, vibration: p.vibration }));
}
