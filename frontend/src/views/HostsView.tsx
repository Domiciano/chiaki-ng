// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Home (FS-02): only the consoles, no top bar. Each console opens its own settings and history;
// the gear in the header has "add by IP", the PlayStation account and the about box.

import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import HostCard from '../components/HostCard';
import { Logo } from '../components/PageHeader';
import { Icon } from '../components/Icons';
import { useConnectionState, useHosts, useSignal } from '../signal/context';
import { SignalError } from '../signal/SignalClient';
import type { Host } from '../types/protocol';

export const WAKE_TIMEOUT_MS = 60000; // CA-02.3

export default function HostsView() {
  const signal = useSignal();
  const hosts = useHosts();
  const conn = useConnectionState();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const pendingConnect = useRef<Record<string, number>>({});

  const setHostBusy = (id: string, msg: string | null) =>
    setBusy((b) => {
      const n = { ...b };
      if (msg) n[id] = msg;
      else delete n[id];
      return n;
    });

  // Finish "Despertar y conectar" once the console reports ready; give up after 60 s.
  useEffect(() => {
    if (!hosts) return;
    for (const h of hosts) {
      if (pendingConnect.current[h.id] === undefined || h.state !== 'ready') continue;
      delete pendingConnect.current[h.id];
      setHostBusy(h.id, 'Consola lista, conectando…');
      // Remote Play needs a moment after the console reports ready (seen in the T-01 spike).
      setTimeout(() => {
        setHostBusy(h.id, null);
        navigate(`/stream/${h.id}`);
      }, 2000);
    }
  }, [hosts, navigate]);

  const run = async (h: Host, label: string, fn: () => Promise<unknown>, keepBusy = false) => {
    setError(null);
    setHostBusy(h.id, label);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof SignalError ? e.message : String(e));
      delete pendingConnect.current[h.id];
      setHostBusy(h.id, null);
      return;
    }
    if (!keepBusy) setHostBusy(h.id, null);
  };

  const wake = (h: Host) => run(h, 'Despertando…', () => signal.request({ type: 'hosts.wake', hostId: h.id }));

  const connect = (h: Host) => {
    if (h.state === 'ready') {
      navigate(`/stream/${h.id}`);
      return;
    }
    const since = Date.now();
    pendingConnect.current[h.id] = since;
    void run(h, 'Despertando la consola… (hasta 60 s)', () => signal.request({ type: 'hosts.wake', hostId: h.id }), true);
    setTimeout(() => {
      if (pendingConnect.current[h.id] !== since) return;
      delete pendingConnect.current[h.id];
      setHostBusy(h.id, null);
      setError(`${h.nickname} no despertó en 60 s. Revisa en la PS5: Ahorro de energía → "Permitir encender la PS5 desde la red".`);
    }, WAKE_TIMEOUT_MS);
  };

  const connLabel = conn === 'open' ? 'Puente conectado' : conn === 'connecting' ? 'Conectando con el puente…' : 'Sin conexión con el puente';

  return (
    <section className="home">
      <header className="home-header">
        <Logo size={52} />
        <div className="home-title">
          <h1>chiaki</h1>
          <span className={`conn conn-${conn}`}>
            <i className="dot" />
            {connLabel}
          </span>
        </div>
        <button className="icon-button" onClick={() => navigate('/settings')} aria-label="General: agregar consola, cuenta PSN" title="General: agregar consola, cuenta PSN">
          <Icon name="gear" />
        </button>
      </header>

      {error && <p className="error">{error}</p>}
      {hosts === null ? (
        <p className="muted">Buscando consolas…</p>
      ) : hosts.length === 0 ? (
        <div className="card empty">
          <h3>No se encontraron consolas</h3>
          <p className="muted">Las de la red de casa aparecen solas. Si tu PS5 está en otra subred, agrégala por IP desde el engranaje.</p>
          <div className="actions">
            <button className="primary" onClick={() => navigate('/settings')}>
              Agregar consola
            </button>
          </div>
        </div>
      ) : (
        <div className="host-grid">
          {hosts.map((h) => (
            <HostCard
              key={h.id}
              host={h}
              busy={busy[h.id] ?? null}
              onConnect={() => connect(h)}
              onSettings={() => navigate(`/hosts/${h.id}/settings`)}
              onHistory={() => navigate(`/hosts/${h.id}/history`)}
              onWake={() => void wake(h)}
              onRegister={() => navigate(`/register?address=${encodeURIComponent(h.address)}`)}
              onRemove={() => void run(h, 'Quitando…', () => signal.request({ type: 'hosts.remove', address: h.address }))}
            />
          ))}
        </div>
      )}
    </section>
  );
}
