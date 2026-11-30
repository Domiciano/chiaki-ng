// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
import { memo, useEffect, useState } from 'react';
import type { ClientStats } from '../rtc/StreamPeer';
import type { BridgeStats, LatencyMode, ConnectionMode } from '../types/protocol';
import { formatBytes } from '../format';
import { DEFAULT_STATS, type StatKey } from '../prefs';
import type { HitchStats } from '../rtc/hitchMeter';

export function describePath(tsPath: string | undefined): { label: string; relay: boolean } {
  if (!tsPath || tsPath === 'unknown') return { label: 'desconocida', relay: false };
  if (tsPath === 'direct') return { label: 'directa', relay: false };
  if (tsPath === 'local') return { label: 'local (mismo equipo)', relay: false };
  if (tsPath.startsWith('derp:')) return { label: `relé DERP (${tsPath.slice(5)})`, relay: true };
  return { label: tsPath, relay: false };
}

const f = (v: number | null | undefined, digits = 0) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : v.toFixed(digits));

const kbps = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : Math.round(v).toLocaleString('es'));

export const LATENCY_MODE_LABEL: Record<LatencyMode, string> = { low: 'latencia mínima', balanced: 'equilibrado', smooth: 'fluidez' };

export const CONNECTION_MODE_LABEL: Record<ConnectionMode, string> = { auto: 'Automático', lan: 'LAN', tailscale: 'Tailscale', internet: 'Internet' };

/** Overlay "Conexión" line (TS-19): the LAN has no Tailscale route to show. */
export function describeConnection(bridge: BridgeStats | null): { label: string; relay: boolean } {
  if (bridge?.connection === 'lan') return { label: 'LAN (red de casa, sin Tailscale)', relay: false };
  if (bridge?.connection === 'internet') return { label: 'Internet (PlayStation Network)', relay: false };
  const path = describePath(bridge?.tsPath);
  return { label: `Tailscale · ruta ${path.label}`, relay: path.relay };
}

export interface LatencyInfo {
  mode: LatencyMode;
  inputIntervalMs: number | null;
  /** "Fluidez" margin, ms; null when this browser does not allow it. */
  marginMs?: number | null;
}

/** Name of each badge, for the picker in Ajustes. */
export const STAT_LABEL: Record<StatKey, string> = {
  resolution: 'Resolución',
  fps: 'FPS',
  hitches: 'Tirones por minuto',
  bitrate: 'Bitrate',
  latency: 'Latencia estimada',
  rtt: 'Ping (RTT)',
  loss: 'Pérdidas',
  jitter: 'Jitter buffer',
  decode: 'Decodificación',
  audio: 'Audio',
  data: 'Datos de la sesión',
  connection: 'Conexión',
};

type Tone = 'good' | 'fair' | 'bad' | undefined;
interface Badge {
  key: string;
  label: string;
  value: string;
  unit?: string;
  tone?: Tone;
  title?: string;
}

const tone = (v: number | null | undefined, good: number, fair: number): Tone =>
  v === null || v === undefined || !Number.isFinite(v) ? undefined : v <= good ? 'good' : v <= fair ? 'fair' : 'bad';

export function buildBadges(keys: readonly StatKey[], bridge: BridgeStats | null, client: ClientStats | null, latency?: LatencyInfo, hitches?: HitchStats | null): Badge[] {
  const out: Badge[] = [];
  const net = client?.rttMs !== null && client?.rttMs !== undefined ? client.rttMs / 2 : null;
  for (const k of keys) {
    switch (k) {
      case 'resolution':
        out.push({ key: k, label: 'Resolución', value: `${f(client?.width ?? bridge?.width)}×${f(client?.height ?? bridge?.height)}` });
        break;
      case 'fps': {
        const fps = client?.fps ?? bridge?.fps ?? null;
        out.push({ key: k, label: 'FPS', value: f(fps), tone: fps === null ? undefined : fps >= 55 ? 'good' : fps >= 40 ? 'fair' : 'bad' });
        break;
      }
      case 'hitches':
        if (hitches)
          out.push({
            key: k,
            label: 'Tirones/min',
            value: String(hitches.perMinute),
            tone: hitches.perMinute <= 2 ? 'good' : hitches.perMinute <= 10 ? 'fair' : 'bad',
            title: hitches.worstMs ? `El más largo: ${Math.round(hitches.worstMs)} ms (último minuto)` : 'Ninguno en el último minuto',
          });
        break;
      case 'bitrate':
        out.push({
          key: k,
          label: 'Bitrate',
          value: ((bridge?.bitrateKbps ?? client?.bitrateKbps ?? NaN) / 1000).toFixed(1).replace('NaN', '–'),
          unit: 'Mbps',
          title: bridge?.targetKbps ? `Máximo ${kbps(bridge.targetKbps)} kbps` : undefined,
        });
        break;
      case 'latency':
        out.push({
          key: k,
          label: 'Latencia',
          value: f(client?.latencyMs),
          unit: 'ms',
          tone: tone(client?.latencyMs, 40, 80),
          title: `red ${f(net, 1)} + jitter buffer ${f(client?.jitterBufferMs, 1)} + decodif. ${f(client?.decodeMs, 1)} ms${latency?.inputIntervalMs != null ? ` · mando ≤${f(latency.inputIntervalMs)} ms` : ''}`,
        });
        break;
      case 'rtt':
        out.push({ key: k, label: 'Ping', value: f(client?.rttMs, 0), unit: 'ms', tone: tone(client?.rttMs, 30, 70) });
        break;
      case 'loss': {
        const lost = (bridge?.framesLost ?? 0) + (client?.packetsLost ?? 0);
        out.push({ key: k, label: 'Pérdidas', value: `${f(bridge?.framesLost)} / ${f(client?.packetsLost)}`, tone: lost === 0 ? 'good' : undefined, title: 'frames perdidos / paquetes perdidos' });
        break;
      }
      case 'jitter':
        out.push({
          key: k,
          label: 'Jitter buffer',
          value: f(client?.jitterBufferMs, 0),
          unit: 'ms',
          title: latency ? `Prioridad: ${LATENCY_MODE_LABEL[latency.mode]}${latency.mode === 'smooth' ? (latency.marginMs != null ? ` (margen ${latency.marginMs} ms)` : ' (este navegador no deja poner margen)') : ''}` : undefined,
        });
        break;
      case 'decode':
        out.push({ key: k, label: 'Decodif.', value: f(client?.decodeMs, 1), unit: 'ms' });
        break;
      case 'audio':
        out.push({ key: k, label: 'Audio', value: f(client?.audioJitterBufferMs, 0), unit: 'ms', title: 'buffer de audio' });
        break;
      case 'data':
        if (bridge?.sessionBytes !== undefined) out.push({ key: k, label: 'Datos', value: formatBytes(bridge.sessionBytes) });
        break;
      case 'connection': {
        const c = describeConnection(bridge);
        const short = bridge?.connection === 'lan' ? 'LAN' : bridge?.connection === 'internet' ? 'Internet' : `Tailscale · ${describePath(bridge?.tsPath).label}`;
        out.push({ key: k, label: 'Conexión', value: short, tone: c.relay ? 'fair' : undefined, title: c.label });
        break;
      }
    }
  }
  return out;
}

export default function StatsOverlay({
  bridge,
  client,
  latency,
  keys = DEFAULT_STATS,
  hitches,
}: {
  bridge: BridgeStats | null;
  client: ClientStats | null;
  latency?: LatencyInfo;
  keys?: readonly StatKey[];
  hitches?: HitchStats | null;
}) {
  const badges = buildBadges(keys, bridge, client, latency, hitches);
  const relay = describeConnection(bridge).relay;
  return (
    <div className="stats-overlay" aria-live="off">
      {badges.map((b) => (
        <div key={b.key} className={`stat-badge${b.tone ? ` tone-${b.tone}` : ''}`} title={b.title}>
          <span className="stat-label">{b.label}</span>
          <span className="stat-value">
            {b.value}
            {b.unit && <small> {b.unit}</small>}
          </span>
        </div>
      ))}
      {relay && <div className="stat-alert">Conexión por relé: más latencia. Revisa la ruta directa de Tailscale.</div>}
    </div>
  );
}

export interface StatsSample {
  bridge: BridgeStats | null;
  client: ClientStats | null;
  hitches: HitchStats | null;
  latency: LatencyInfo;
}

/** The overlay with its own once-a-second sample: one small re-render per second, never the
 *  stream view around the video (two re-renders a second there lined up with two hitches). */
export const LiveStats = memo(
  function LiveStats({ keys, sample }: { keys: readonly StatKey[]; sample: () => Promise<StatsSample> }) {
    const [s, setS] = useState<StatsSample | null>(null);
    useEffect(() => {
      let alive = true;
      const tick = () => void sample().then((x) => alive && setS(x));
      tick();
      const t = setInterval(tick, 1000);
      return () => {
        alive = false;
        clearInterval(t);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    if (!s) return null;
    return <StatsOverlay keys={keys} bridge={s.bridge} client={s.client} hitches={s.hitches} latency={s.latency} />;
  },
  (a, b) => a.keys === b.keys,
);
