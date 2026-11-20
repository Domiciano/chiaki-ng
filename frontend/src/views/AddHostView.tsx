// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Agregar (FS-02): add a console by IP, for consoles discovery cannot see (other subnet).

import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSignal } from '../signal/context';
import { SignalError } from '../signal/SignalClient';
import { isIPv4 } from '../validation';

export default function AddHostView() {
  const signal = useSignal();
  const navigate = useNavigate();
  const [address, setAddress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isIPv4(address)) {
      setError('Escribe una dirección IPv4, por ejemplo 192.168.1.2.');
      return;
    }
    setBusy(true);
    try {
      await signal.request({ type: 'hosts.add', address: address.trim() });
      navigate('/');
    } catch (err) {
      setError(err instanceof SignalError ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h2>Agregar consola</h2>
      <form className="card form" onSubmit={add}>
        <label htmlFor="addr">Dirección IP de la consola</label>
        <input id="addr" inputMode="decimal" placeholder="192.168.1.2" value={address} onChange={(e) => setAddress(e.target.value)} />
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button className="primary" type="submit" disabled={busy}>
            Agregar
          </button>
        </div>
      </form>
      <div className="card">
        <p className="muted">Las consolas de la misma red aparecen solas en Consolas. Agrégala por IP si está en otra subred.</p>
        <ul className="muted">
          <li>La IP se ve en la PS5: Ajustes → Red → Ver el estado de la conexión.</li>
          <li>En la PS5: Ajustes → Sistema → Uso a distancia activado.</li>
        </ul>
      </div>
    </section>
  );
}
