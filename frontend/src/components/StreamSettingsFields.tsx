// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Resolution / FPS / bitrate fields, shared by the defaults (Ajustes) and per-console settings.

import type { ConnectionMode, LatencyMode, StreamSettings } from '../types/protocol';
import { CONNECTION_MODE_LABEL, LATENCY_MODE_LABEL } from './StatsOverlay';

/** chiaki_connect_video_profile_preset bitrates (lib/src/session.c), kbps. */
export const AUTO_BITRATE: Readonly<Record<StreamSettings['resolution'], number>> = { '360p': 2000, '540p': 6000, '720p': 10000, '1080p': 15000 };

const kbps = (n: number) => n.toLocaleString('es');

/** FS-06 R6: warn when the manual maximum is below the automatic one for the resolution. */
export function bitrateWarning(d: QualityDraft): string | null {
  const auto = AUTO_BITRATE[d.settings.resolution];
  return d.manual && d.bitrate < auto ? `Menos que el automático para ${d.settings.resolution}: la imagen se verá menos nítida.` : null;
}

export interface QualityDraft {
  settings: StreamSettings;
  manual: boolean; // manual bitrate
  bitrate: number; // kbps, used when manual
}

/** One line under the "Conexión" selector (FS-17). */
export const CONNECTION_HELP: Readonly<Record<ConnectionMode, string>> = {
  auto: 'LAN si estás en la red de casa; si no, Tailscale.',
  lan: 'En la red de casa, sin pasar por Tailscale: el camino más corto.',
  tailscale: 'Fuera de casa: por el túnel de Tailscale hasta el PC, y del PC al PS5.',
  internet: 'Como PS Remote Play: este PC llega al PS5 por PlayStation Network. Para un PC fuera de la red del PS5 (un portátil de viaje). Inicia sesión en PlayStation en Ajustes.',
};

export function draftFrom(s: StreamSettings): QualityDraft {
  const settings = { ...s, latencyMode: s.latencyMode ?? 'balanced', connectionMode: s.connectionMode ?? 'auto' };
  return { settings, manual: s.bitrateKbps > 0, bitrate: s.bitrateKbps > 0 ? s.bitrateKbps : AUTO_BITRATE[s.resolution] };
}

export function settingsFrom(d: QualityDraft): StreamSettings {
  return { ...d.settings, bitrateKbps: d.manual ? d.bitrate : 0 };
}

export function describeQuality(s: StreamSettings): string {
  const rate = s.bitrateKbps > 0 ? `máx. ${kbps(s.bitrateKbps)} kbps` : `automático (${kbps(AUTO_BITRATE[s.resolution])} kbps)`;
  return `${s.resolution} · ${s.fps} fps · ${rate} · ${LATENCY_MODE_LABEL[s.latencyMode ?? 'balanced']} · ${CONNECTION_MODE_LABEL[s.connectionMode ?? 'auto']}`;
}

export default function StreamSettingsFields({ draft, onChange, disabled }: { draft: QualityDraft; onChange: (d: QualityDraft) => void; disabled?: boolean }) {
  const { settings, manual, bitrate } = draft;
  const auto = AUTO_BITRATE[settings.resolution];
  const warning = bitrateWarning(draft);
  return (
    <>
      <label>
        Resolución
        <select disabled={disabled} value={settings.resolution} onChange={(e) => {
            const resolution = e.target.value as StreamSettings['resolution'];
            // An untouched manual value follows the resolution's automatic one.
            const follow = !manual || bitrate === auto;
            onChange({ ...draft, settings: { ...settings, resolution }, bitrate: follow ? AUTO_BITRATE[resolution] : bitrate });
          }}>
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
        <legend>Bitrate máximo</legend>
        <label className="row">
          <input type="radio" checked={!manual} onChange={() => onChange({ ...draft, manual: false })} /> Automático ({kbps(auto)} kbps a {settings.resolution})
        </label>
        <label className="row">
          <input type="radio" checked={manual} onChange={() => onChange({ ...draft, manual: true, bitrate: manual ? bitrate : auto })} /> Manual
          <input type="number" min={2000} max={50000} step={500} disabled={disabled || !manual} value={bitrate} onChange={(e) => onChange({ ...draft, bitrate: Number(e.target.value) })} /> kbps
        </label>
        {warning && <p className="warn-text">{warning}</p>}
        <p className="muted">Es el máximo que se pide a la consola: en menús o escenas quietas envía menos, así que la cifra de las estadísticas varía.</p>
      </fieldset>
      <label>
        Prioridad
        <select disabled={disabled} value={settings.latencyMode} onChange={(e) => onChange({ ...draft, settings: { ...settings, latencyMode: e.target.value as LatencyMode } })}>
          <option value="low">Latencia mínima (red estable; con pérdidas el sonido se puede atrasar)</option>
          <option value="balanced">Equilibrado (recomendado)</option>
          <option value="smooth">Fluidez (+60 ms de margen: menos tirones con Wi-Fi o datos móviles)</option>
        </select>
      </label>
      <label>
        Conexión
        <select disabled={disabled} value={settings.connectionMode} onChange={(e) => onChange({ ...draft, settings: { ...settings, connectionMode: e.target.value as ConnectionMode } })}>
          <option value="auto">Automático</option>
          <option value="lan">LAN (red de casa)</option>
          <option value="tailscale">Tailscale (por el PC de casa)</option>
          <option value="internet">Internet (PlayStation Network)</option>
        </select>
      </label>
      <p className="muted">{CONNECTION_HELP[settings.connectionMode ?? 'auto']}</p>
      {settings.connectionMode === 'internet' && (
        <>
          <label className="row">
            <input type="checkbox" disabled={disabled} checked={!!settings.portGuessing} onChange={(e) => onChange({ ...draft, settings: { ...settings, portGuessing: e.target.checked } })} />{' '}
            Adivinar puertos (si no conecta con datos móviles o redes estrictas)
          </label>
        </>
      )}
    </>
  );
}
