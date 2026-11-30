// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Agregar (FS-02), on the gear page: add a console by IP, for consoles discovery cannot see
// (other subnet). Back to the consoles once the bridge has it.

import { useState, type FormEvent } from 'react';
import { useSignal } from '../signal/context';
import { SignalError } from '../signal/SignalClient';
import { isIPv4 } from '../validation';
import { useNavigate } from 'react-router-dom';

export default function AddHostCard() {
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
    <form className="card form add-form" onSubmit={add}>
      <h3>Agregar consola</h3>
      <p className="muted">Las consolas de la misma red aparecen solas. Si está en otra subred, agrégala por IP.</p>
      <input inputMode="decimal" placeholder="192.168.1.2" aria-label="Dirección IP de la consola" value={address} onChange={(e) => setAddress(e.target.value)} />
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button className="primary grow" type="submit" disabled={busy}>
          Agregar
        </button>
      </div>
      <details className="muted tips">
        <summary>¿No aparece?</summary>
        <ul>
          <li>La IP se ve en la PS5: Ajustes → Red → Ver el estado de la conexión.</li>
          <li>En la PS5: Ajustes → Sistema → Uso a distancia activado.</li>
          <li>En reposo: "Mantener conexión a internet" y "Permitir encender la PS5 desde la red".</li>
        </ul>
      </details>
    </form>
  );
}
