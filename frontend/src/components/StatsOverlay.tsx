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

export default function StatsOverlay({ bridge, client }: { bridge: BridgeStats | null; client: ClientStats | null }) {
  const path = describePath(bridge?.tsPath);
  return (
    <div className="stats-overlay" aria-live="off">
      <div>
        {f(client?.width ?? bridge?.width)}×{f(client?.height ?? bridge?.height)} · {f(client?.fps)} fps
      </div>
      <div>
        {f(bridge?.bitrateKbps ?? client?.bitrateKbps)} kbps · frames perdidos {f(bridge?.framesLost)} · paquetes perdidos {f(client?.packetsLost)}
      </div>
      <div>
        RTT {f(client?.rttMs, 1)} ms · jitter buffer {f(client?.jitterBufferMs, 1)} ms · decodif. {f(client?.decodeMs, 1)} ms
      </div>
      <div>Latencia estimada {f(client?.latencyMs, 0)} ms</div>
      {bridge?.sessionBytes !== undefined && <div>Datos de esta sesión: {formatBytes(bridge.sessionBytes)}</div>}
      <div className={path.relay ? 'warn' : ''}>Ruta: {path.label}</div>
      {path.relay && <div className="warn">Conexión por relé: más latencia. Revisa la ruta directa de Tailscale.</div>}
    </div>
  );
}
