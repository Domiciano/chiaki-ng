// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
import type { ClientStats } from '../rtc/StreamPeer';
import type { BridgeStats } from '../types/protocol';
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

export interface LatencyInfo {
  lowLatency: boolean;
  inputIntervalMs: number | null;
}

export default function StatsOverlay({ bridge, client, latency }: { bridge: BridgeStats | null; client: ClientStats | null; latency?: LatencyInfo }) {
  const path = describePath(bridge?.tsPath);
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
      {latency && <div>Prioridad: {latency.lowLatency ? 'latencia mínima' : 'fluidez'}</div>}
      {bridge?.sessionBytes !== undefined && <div>Datos de esta sesión: {formatBytes(bridge.sessionBytes)}</div>}
      <div className={path.relay ? 'warn' : ''}>Ruta: {path.label}</div>
      {path.relay && <div className="warn">Conexión por relé: más latencia. Revisa la ruta directa de Tailscale.</div>}
    </div>
  );
}
