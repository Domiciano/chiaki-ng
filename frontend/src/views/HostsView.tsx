// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Consolas (FS-02): live list, wake, connect, register, forget, add by IP.

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import HostCard from '../components/HostCard';
import { useHosts, useSignal } from '../signal/context';
import { SignalError } from '../signal/SignalClient';
import type { Host } from '../types/protocol';
import { isIPv4 } from '../validation';

export const WAKE_TIMEOUT_MS = 60000; // CA-02.3

export default function HostsView() {
  const signal = useSignal();
  const hosts = useHosts();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [address, setAddress] = useState('');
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

  const addByIp = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isIPv4(address)) {
      setError('Escribe una dirección IPv4, por ejemplo 192.168.1.2.');
      return;
    }
    try {
      await signal.request({ type: 'hosts.add', address: address.trim() });
      setAddress('');
    } catch (err) {
      setError(err instanceof SignalError ? err.message : String(err));
    }
  };

  return (
    <section>
      <h2>Consolas</h2>
      {error && <p className="error">{error}</p>}
      {hosts === null ? (
        <p className="muted">Buscando consolas…</p>
      ) : hosts.length === 0 ? (
        <div className="card">
          <p>No se encontraron consolas en la red.</p>
          <ul className="muted">
            <li>El puente y la PS5 deben estar en la red de casa; si están en subredes distintas, agrega la consola por IP.</li>
            <li>En la PS5: Ajustes → Sistema → Uso a distancia activado.</li>
            <li>En reposo: "Mantener conexión a internet" y "Permitir encender la PS5 desde la red".</li>
          </ul>
        </div>
      ) : (
        <div className="grid">
          {hosts.map((h) => (
            <HostCard
              key={h.id}
              host={h}
              busy={busy[h.id] ?? null}
              onConnect={() => connect(h)}
              onWake={() => void wake(h)}
              onRegister={() => navigate(`/register?address=${encodeURIComponent(h.address)}`)}
              onForget={() => void run(h, 'Olvidando…', () => signal.request({ type: 'hosts.forget', hostId: h.id }))}
              onRemove={() => void run(h, 'Quitando…', () => signal.request({ type: 'hosts.remove', address: h.address }))}
            />
          ))}
        </div>
      )}
      <form className="card inline-form" onSubmit={addByIp}>
        <label htmlFor="addr">Agregar consola por IP</label>
        <input id="addr" inputMode="decimal" placeholder="192.168.1.2" value={address} onChange={(e) => setAddress(e.target.value)} />
        <button type="submit">Agregar</button>
      </form>
    </section>
  );
}
