// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
import type { Host } from '../types/protocol';
import { CONNECTION_MODE_LABEL } from './StatsOverlay';

const STATE_LABEL: Record<Host['state'], string> = { ready: 'Lista', standby: 'En reposo', unknown: 'Desconocido' };

export interface HostCardProps {
  host: Host;
  busy: string | null;
  onConnect: () => void;
  onSettings: () => void;
  onWake: () => void;
  onRegister: () => void;
  onRemove: () => void;
}

export default function HostCard({ host, busy, onConnect, onSettings, onWake, onRegister, onRemove }: HostCardProps) {
  return (
    <article className="card host">
      <div className="host-head">
        <h3>{host.nickname || host.id}</h3>
        <span className={`badge state-${host.state}`}>{STATE_LABEL[host.state]}</span>
      </div>
      <p className="muted">
        {host.target.toUpperCase()} · {host.address || 'sin dirección'}
        {host.manual && ' · agregada por IP'}
        {host.registered ? ' · registrada' : ' · sin registrar'}
        {host.registered && host.connectionMode && ` · conexión: ${CONNECTION_MODE_LABEL[host.connectionMode]}`}
      </p>
      {host.runningApp && <p className="muted">Jugando: {host.runningApp}</p>}
      {busy && <p className="info">{busy}</p>}
      <div className="actions">
        {host.registered ? (
          <>
            {/* "Conectar" on a console in rest mode wakes it first (arch_spine §4) */}
            <button className="primary" disabled={!!busy || host.state === 'unknown'} onClick={onConnect}>
              {host.state === 'standby' ? 'Despertar y conectar' : 'Conectar'}
            </button>
            {host.state === 'standby' && (
              <button disabled={!!busy} onClick={onWake}>
                Despertar
              </button>
            )}
            <button disabled={!!busy} onClick={onSettings}>
              Ajustes
            </button>
          </>
        ) : (
          <>
            <button className="primary" disabled={host.state !== 'ready'} onClick={onRegister} title={host.state !== 'ready' ? 'La consola debe estar encendida para registrarla' : ''}>
              Registrar
            </button>
            {host.manual && <button onClick={onRemove}>Quitar</button>}
          </>
        )}
      </div>
    </article>
  );
}
