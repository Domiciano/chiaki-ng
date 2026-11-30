// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
import type { Host } from '../types/protocol';
import { CONNECTION_MODE_LABEL } from './StatsOverlay';
import { Icon } from './Icons';

const STATE_LABEL: Record<Host['state'], string> = { ready: 'Encendida', standby: 'En reposo', unknown: 'Sin respuesta' };

export interface HostCardProps {
  host: Host;
  busy: string | null;
  onConnect: () => void;
  onSettings: () => void;
  onHistory: () => void;
  onWake: () => void;
  onRegister: () => void;
  onRemove: () => void;
}

export default function HostCard({ host, busy, onConnect, onSettings, onHistory, onWake, onRegister, onRemove }: HostCardProps) {
  const chips = [host.target.toUpperCase(), host.address || 'sin dirección'];
  if (host.manual) chips.push('por IP');
  if (host.registered && host.connectionMode) chips.push(CONNECTION_MODE_LABEL[host.connectionMode]);
  return (
    <article className={`host-card state-${host.state}`}>
      <div className="host-head">
        <div>
          <h3>{host.nickname || host.id}</h3>
          <span className="host-state">
            <i className="dot" />
            {STATE_LABEL[host.state]}
            {!host.registered && ' · sin registrar'}
          </span>
        </div>
        {host.registered && (
          <div className="host-tools">
            <button className="icon-button" disabled={!!busy} onClick={onHistory} aria-label="Historial" title="Historial de sesiones">
              <Icon name="history" size={20} />
            </button>
            <button className="icon-button" disabled={!!busy} onClick={onSettings} aria-label="Ajustes de la consola" title="Ajustes de la consola">
              <Icon name="gear" size={20} />
            </button>
          </div>
        )}
      </div>
      <div className="chips">
        {chips.map((c) => (
          <span key={c} className="chip">
            {c}
          </span>
        ))}
      </div>
      {host.runningApp && <p className="playing">▶ {host.runningApp}</p>}
      {busy && <p className="info">{busy}</p>}
      <div className="actions">
        {host.registered ? (
          <>
            {/* "Conectar" on a console in rest mode wakes it first (arch_spine §4) */}
            <button className="primary grow" disabled={!!busy || host.state === 'unknown'} onClick={onConnect}>
              {host.state === 'standby' ? 'Despertar y jugar' : 'Jugar'}
            </button>
            {host.state === 'standby' && (
              <button className="icon-button" disabled={!!busy} onClick={onWake} aria-label="Solo despertar" title="Solo despertar">
                <Icon name="power" size={20} />
              </button>
            )}
          </>
        ) : (
          <>
            <button className="primary grow" disabled={host.state !== 'ready'} onClick={onRegister} title={host.state !== 'ready' ? 'La consola debe estar encendida para registrarla' : ''}>
              Registrar
            </button>
            {host.manual && <button onClick={onRemove}>Quitar</button>}
          </>
        )}
      </div>
    </article>
  );
}
