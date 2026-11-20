// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Data usage of one console: this month and all time split by network, and the session
// history. Each session is tagged Wi-Fi or mobile data when it ends (or here, later).

import { useState } from 'react';
import { formatBytes, formatDuration } from '../format';
import type { HostUsage, Network, UsageSession, UsageTotals } from '../types/protocol';

const NETWORK_LABEL: Record<Network, string> = { wifi: 'Wi-Fi', mobile: 'Datos móviles' };

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
}

function monthName(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return month;
  return new Date(y, m - 1, 1).toLocaleString('es', { month: 'long', year: 'numeric' });
}

function Split({ t }: { t: UsageTotals }) {
  return (
    <span className="usage-split">
      <span className="net-mobile">Datos móviles {formatBytes(t.mobile)}</span>
      <span className="net-wifi">Wi-Fi {formatBytes(t.wifi)}</span>
      {t.unknown > 0 && <span className="muted">Sin indicar {formatBytes(t.unknown)}</span>}
    </span>
  );
}

function SessionRow({ s, onTag }: { s: UsageSession; onTag: (n: Network) => void }) {
  return (
    <li className="session-row">
      <div>
        <div>{formatDate(s.startedAt)}</div>
        <div className="muted">
          {formatDuration(s.seconds)} · {formatBytes(s.bytes)}
        </div>
      </div>
      {s.network ? (
        <button
          className={`net-badge net-${s.network}`}
          title="Cambiar la red de esta sesión"
          onClick={() => onTag(s.network === 'wifi' ? 'mobile' : 'wifi')}
        >
          {NETWORK_LABEL[s.network]}
        </button>
      ) : (
        <span className="net-ask">
          <button onClick={() => onTag('wifi')}>Wi-Fi</button>
          <button onClick={() => onTag('mobile')}>Datos</button>
        </span>
      )}
    </li>
  );
}

export default function UsageCard({ usage, onTag, onReset }: { usage: HostUsage; onTag: (sessionId: number, n: Network) => void; onReset: () => void }) {
  const [confirmReset, setConfirmReset] = useState(false);
  const { thisMonth, total, history } = usage;
  return (
    <div className="card">
      <h3>Consumo de datos</h3>
      {total.sessions === 0 ? (
        <p className="muted">Sin sesiones registradas{usage.since ? ` desde el ${formatDate(usage.since)}` : ''}.</p>
      ) : (
        <dl className="usage">
          <dt>Este mes ({monthName(usage.month)})</dt>
          <dd>
            <b>{formatBytes(thisMonth.bytes)}</b> en {thisMonth.sessions} {thisMonth.sessions === 1 ? 'sesión' : 'sesiones'}
            <Split t={thisMonth} />
          </dd>
          <dt>Total</dt>
          <dd>
            <b>{formatBytes(total.bytes)}</b> en {total.sessions} {total.sessions === 1 ? 'sesión' : 'sesiones'}, desde el {formatDate(usage.since)}
            <Split t={total} />
          </dd>
        </dl>
      )}

      {history.length > 0 && (
        <>
          <h3>Historial de sesiones</h3>
          <ul className="session-list">
            {history.map((s) => (
              <SessionRow key={s.id} s={s} onTag={(n) => onTag(s.id, n)} />
            ))}
          </ul>
          {total.sessions > history.length && <p className="muted">Se muestran las {history.length} sesiones más recientes.</p>}
        </>
      )}

      <p className="muted">
        Estimación del puente: video, audio y mando, con las cabeceras de red de cada paquete. La red es la que indicaste al
        terminar cada sesión; toca la etiqueta para cambiarla.
      </p>
      <div className="actions">
        {confirmReset ? (
          <>
            <button
              className="danger"
              onClick={() => {
                setConfirmReset(false);
                onReset();
              }}
            >
              Confirmar: borrar historial
            </button>
            <button onClick={() => setConfirmReset(false)}>Cancelar</button>
          </>
        ) : (
          <button onClick={() => setConfirmReset(true)} disabled={total.sessions === 0}>
            Borrar historial
          </button>
        )}
      </div>
    </div>
  );
}
