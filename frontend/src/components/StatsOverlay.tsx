// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
import type { ClientStats } from '../rtc/StreamPeer';
import type { BridgeStats, LatencyMode, ConnectionMode } from '../types/protocol';
import { formatBytes } from '../format';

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

/** How far the sound runs behind the image, from both jitter buffers; null if under 60 ms. */
export function audioLagMs(c: ClientStats | null): number | null {
  if (!c || c.audioJitterBufferMs === null || c.jitterBufferMs === null) return null;
  const lag = c.audioJitterBufferMs - c.jitterBufferMs;
  return lag >= 60 ? lag : null;
}

export interface LatencyInfo {
  mode: LatencyMode;
  inputIntervalMs: number | null;
  /** "Fluidez" margin, ms; null when this browser does not allow it. */
  marginMs?: number | null;
}

export default function StatsOverlay({ bridge, client, latency }: { bridge: BridgeStats | null; client: ClientStats | null; latency?: LatencyInfo }) {
  const path = describeConnection(bridge);
  const lag = audioLagMs(client);
  const net = client?.rttMs !== null && client?.rttMs !== undefined ? client.rttMs / 2 : null;
  return (
    <div className="stats-overlay" aria-live="off">
      <div>
        {f(client?.width ?? bridge?.width)}×{f(client?.height ?? bridge?.height)} · {f(client?.fps)} fps
      </div>
      <div>
        Bitrate {kbps(bridge?.bitrateKbps ?? client?.bitrateKbps)} kbps{bridge?.targetKbps ? ` (máx. ${kbps(bridge.targetKbps)})` : ''} · frames perdidos {f(bridge?.framesLost)} · paquetes perdidos {f(client?.packetsLost)}
      </div>
      <div>
        RTT {f(client?.rttMs, 1)} ms · jitter buffer {f(client?.jitterBufferMs, 1)} ms · decodif. {f(client?.decodeMs, 1)} ms
      </div>
      <div>
        Latencia estimada {f(client?.latencyMs, 0)} ms = red {f(net, 1)} · jitter buffer {f(client?.jitterBufferMs, 1)} · decodif. {f(client?.decodeMs, 1)}
        {latency?.inputIntervalMs != null && <> · mando ≤{f(latency.inputIntervalMs, 0)}</>}
      </div>
      {latency && (
        <div>
          Prioridad: {LATENCY_MODE_LABEL[latency.mode]}
          {latency.mode === 'smooth' && (latency.marginMs != null ? <> (margen {latency.marginMs} ms)</> : <> (este navegador no deja poner margen)</>)} ·{' '}
          {client?.audioPath === 'queue' ? (
            <>
              audio como chiaki: {f(client.audioJitterBufferMs, 0)} ms (cola {f(client.audioTargetMs, 0)}) · cortes {f(client.audioUnderruns)} · descartes {f(client.audioDrops)}
            </>
          ) : (
            <>audio {f(client?.audioJitterBufferMs, 0)} ms de buffer</>
          )}
        </div>
      )}
      {lag !== null && (
        <div className="warn">
          El sonido va ~{f(lag, 0)} ms detrás de la imagen por la red
          {client?.audioPath === 'queue' ? '; se pone al día solo' : latency?.mode === 'low' ? '. Con "Equilibrado" van más parejos' : ''}.
        </div>
      )}
      {bridge?.sessionBytes !== undefined && <div>Datos de esta sesión: {formatBytes(bridge.sessionBytes)}</div>}
      <div className={path.relay ? 'warn' : ''}>Conexión: {path.label}</div>
      {path.relay && <div className="warn">Conexión por relé: más latencia. Revisa la ruta directa de Tailscale.</div>}
    </div>
  );
}
