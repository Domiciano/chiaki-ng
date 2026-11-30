// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// History of one console, its own page: data usage this month and in total (split by network) as
// tiles, then the sessions grouped by day. Each session is tagged Wi-Fi or mobile data when it
// ends (or here, later).

import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useConnectionState, useHosts, useSignal } from '../signal/context';
import { SignalError } from '../signal/SignalClient';
import PageHeader from '../components/PageHeader';
import { formatBytes, formatDuration } from '../format';
import type { HostUsage, Network, UsageSession, UsageTotals } from '../types/protocol';

const NETWORK_LABEL: Record<Network, string> = { wifi: 'Wi-Fi', mobile: 'Datos' };

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
}

function monthName(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return month;
  return new Date(y, m - 1, 1).toLocaleString('es', { month: 'long', year: 'numeric' });
}

/** "Hoy", "Ayer" or the date, for the day headings. */
export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Ayer';
  return d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

/** Sessions grouped by calendar day, keeping their order (newest first). */
export function groupByDay(sessions: UsageSession[], now = new Date()): { day: string; sessions: UsageSession[] }[] {
  const out: { day: string; sessions: UsageSession[] }[] = [];
  for (const s of sessions) {
    const day = dayLabel(s.startedAt, now);
    const last = out[out.length - 1];
    if (last && last.day === day) last.sessions.push(s);
    else out.push({ day, sessions: [s] });
  }
  return out;
}

function SplitBar({ t }: { t: UsageTotals }) {
  const sum = t.mobile + t.wifi + t.unknown || 1;
  return (
    <>
      <div className="split-bar" aria-hidden="true">
        <span className="net-wifi-bg" style={{ width: `${(t.wifi / sum) * 100}%` }} />
        <span className="net-mobile-bg" style={{ width: `${(t.mobile / sum) * 100}%` }} />
      </div>
      <div className="split-legend">
        <span className="net-wifi">Wi-Fi {formatBytes(t.wifi)}</span>
        <span className="net-mobile">Datos {formatBytes(t.mobile)}</span>
        {t.unknown > 0 && <span className="muted">Sin indicar {formatBytes(t.unknown)}</span>}
      </div>
    </>
  );
}

function SessionRow({ s, onTag }: { s: UsageSession; onTag: (n: Network) => void }) {
  const time = new Date(s.startedAt);
  return (
    <li className="session-row">
      <span className="session-time">{Number.isNaN(time.getTime()) ? '' : time.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}</span>
      <span className="session-main">
        <b>{formatBytes(s.bytes)}</b>
        <span className="muted">{formatDuration(s.seconds)}</span>
      </span>
      {s.network ? (
        <button className={`net-badge net-${s.network}`} title="Cambiar la red de esta sesión" onClick={() => onTag(s.network === 'wifi' ? 'mobile' : 'wifi')}>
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

const errText = (e: unknown) => (e instanceof SignalError ? e.message : String(e));

export default function HostHistoryView() {
  const { hostId = '' } = useParams();
  const signal = useSignal();
  const conn = useConnectionState();
  const host = useHosts()?.find((h) => h.id === hostId);
  const [usage, setUsage] = useState<HostUsage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (conn !== 'open') return;
    signal
      .request<'usage'>({ type: 'usage.get', hostId })
      .then(setUsage)
      .catch((e) => setError(errText(e)));
  }, [signal, conn, hostId]);

  const act = async (req: Parameters<typeof signal.request>[0]) => {
    try {
      setUsage(await signal.request<'usage'>(req));
    } catch (e) {
      setError(errText(e));
    }
  };

  const name = host?.nickname || hostId;
  const header = <PageHeader title="Historial" subtitle={name} />;
  if (!usage)
    return (
      <section>
        {header}
        {error ? <p className="error">{error}</p> : <p className="muted">Cargando historial…</p>}
      </section>
    );

  const { thisMonth, total, history } = usage;
  return (
    <section>
      {header}
      {error && <p className="error">{error}</p>}

      <div className="tiles">
        <div className="tile">
          <span className="tile-label">{monthName(usage.month)}</span>
          <span className="tile-value">{formatBytes(thisMonth.bytes)}</span>
          <span className="muted">
            {thisMonth.sessions} {thisMonth.sessions === 1 ? 'sesión' : 'sesiones'}
          </span>
          <SplitBar t={thisMonth} />
        </div>
        <div className="tile">
          <span className="tile-label">Total</span>
          <span className="tile-value">{formatBytes(total.bytes)}</span>
          <span className="muted">
            {total.sessions} {total.sessions === 1 ? 'sesión' : 'sesiones'}
            {usage.since ? ` desde el ${new Date(usage.since).toLocaleDateString('es', { dateStyle: 'medium' })}` : ''}
          </span>
          <SplitBar t={total} />
        </div>
      </div>

      {history.length === 0 ? (
        <p className="muted">Sin sesiones registradas.</p>
      ) : (
        <div className="card history">
          {groupByDay(history).map((g) => (
            <div key={g.day} className="history-day">
              <h4>{g.day}</h4>
              <ul className="session-list">
                {g.sessions.map((s) => (
                  <SessionRow key={s.id} s={s} onTag={(n) => void act({ type: 'usage.tag', hostId, sessionId: s.id, network: n })} />
                ))}
              </ul>
            </div>
          ))}
          {total.sessions > history.length && <p className="muted">Se muestran las {history.length} sesiones más recientes.</p>}
        </div>
      )}

      <p className="muted small">
        Estimación del puente: video, audio y mando, con las cabeceras de red de cada paquete. La red es la que indicaste al terminar cada
        sesión; toca la etiqueta para cambiarla.
      </p>
      <div className="actions">
        {confirmReset ? (
          <>
            <button
              className="danger"
              onClick={() => {
                setConfirmReset(false);
                void act({ type: 'usage.reset', hostId });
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
    </section>
  );
}
