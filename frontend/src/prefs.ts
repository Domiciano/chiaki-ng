// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Browser-side preferences (FS-06 R1): dead zone and stats overlay live in localStorage.

import { DEFAULT_DEADZONE } from './input/mapping';

export interface LocalPrefs {
  deadzone: number; // 0..0.30
  showStatsOnStart: boolean;
}

const KEY = 'chiaki-web.prefs.v1';
export const DEFAULT_PREFS: LocalPrefs = { deadzone: DEFAULT_DEADZONE, showStatsOnStart: false };

export function clampDeadzone(v: number): number {
  return Number.isFinite(v) ? Math.min(0.3, Math.max(0, v)) : DEFAULT_DEADZONE;
}

export function loadPrefs(storage: Pick<Storage, 'getItem'> = localStorage): LocalPrefs {
  try {
    const raw = JSON.parse(storage.getItem(KEY) ?? '{}') as Partial<LocalPrefs>;
    return {
      deadzone: clampDeadzone(typeof raw.deadzone === 'number' ? raw.deadzone : DEFAULT_PREFS.deadzone),
      showStatsOnStart: typeof raw.showStatsOnStart === 'boolean' ? raw.showStatsOnStart : DEFAULT_PREFS.showStatsOnStart,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(p: LocalPrefs, storage: Pick<Storage, 'setItem'> = localStorage) {
  storage.setItem(KEY, JSON.stringify({ deadzone: clampDeadzone(p.deadzone), showStatsOnStart: p.showStatsOnStart }));
}
