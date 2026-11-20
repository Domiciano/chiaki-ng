// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Resolution / FPS / bitrate fields, shared by the defaults (Ajustes) and per-console settings.

import type { StreamSettings } from '../types/protocol';

export interface QualityDraft {
  settings: StreamSettings;
  manual: boolean; // manual bitrate
  bitrate: number; // kbps, used when manual
}

export function draftFrom(s: StreamSettings): QualityDraft {
  return { settings: s, manual: s.bitrateKbps > 0, bitrate: s.bitrateKbps > 0 ? s.bitrateKbps : 10000 };
}

export function settingsFrom(d: QualityDraft): StreamSettings {
  return { ...d.settings, bitrateKbps: d.manual ? d.bitrate : 0 };
}

export function describeQuality(s: StreamSettings): string {
  return `${s.resolution} · ${s.fps} fps · ${s.bitrateKbps > 0 ? `${s.bitrateKbps} kbps` : 'bitrate automático'}`;
}

export default function StreamSettingsFields({ draft, onChange, disabled }: { draft: QualityDraft; onChange: (d: QualityDraft) => void; disabled?: boolean }) {
  const { settings, manual, bitrate } = draft;
  return (
    <>
      <label>
        Resolución
        <select disabled={disabled} value={settings.resolution} onChange={(e) => onChange({ ...draft, settings: { ...settings, resolution: e.target.value as StreamSettings['resolution'] } })}>
          <option value="360p">360p</option>
          <option value="540p">540p</option>
          <option value="720p">720p</option>
          <option value="1080p">1080p</option>
        </select>
      </label>
      <label>
        FPS
        <select disabled={disabled} value={settings.fps} onChange={(e) => onChange({ ...draft, settings: { ...settings, fps: Number(e.target.value) as 30 | 60 } })}>
          <option value={30}>30</option>
          <option value={60}>60</option>
        </select>
      </label>
      <fieldset disabled={disabled}>
        <legend>Bitrate</legend>
        <label className="row">
          <input type="radio" checked={!manual} onChange={() => onChange({ ...draft, manual: false })} /> Automático según la resolución
        </label>
        <label className="row">
          <input type="radio" checked={manual} onChange={() => onChange({ ...draft, manual: true })} /> Manual
          <input type="number" min={2000} max={50000} step={500} disabled={disabled || !manual} value={bitrate} onChange={(e) => onChange({ ...draft, bitrate: Number(e.target.value) })} /> kbps
        </label>
      </fieldset>
    </>
  );
}
