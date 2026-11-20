// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Registro con PIN (FS-03). The PIN only travels to the bridge and is never stored.

import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useSignal } from '../signal/context';
import { SignalError } from '../signal/SignalClient';
import { isIPv4, isValidPin, isValidPsnAccountId } from '../validation';

export default function RegisterView() {
  const signal = useSignal();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [address, setAddress] = useState(params.get('address') ?? '');
  const [pin, setPin] = useState('');
  const [account, setAccount] = useState('');
  const [status, setStatus] = useState<'idle' | 'working' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isIPv4(address)) return setError('La dirección de la consola no es válida.');
    if (!isValidPin(pin)) return setError('El PIN debe tener 8 dígitos.');
    if (!isValidPsnAccountId(account)) return setError('El ID de cuenta PSN debe ser un base64 de 8 bytes (por ejemplo, "AbCdEfGhIjk=").');
    setStatus('working');
    try {
      const r = await signal.request<'regist.result'>({ type: 'regist.start', address: address.trim(), pin: pin.trim(), psnAccountId: account.trim() }, 60000);
      if (r.ok) {
        setStatus('done');
        setTimeout(() => navigate('/'), 1200);
        return;
      }
      setError(
        r.error === 'canceled'
          ? 'El registro se canceló.'
          : 'El PIN no es válido o expiró, o la consola no respondió. Genera un PIN nuevo en la consola y verifica que esté encendida.',
      );
    } catch (err) {
      setError(err instanceof SignalError && err.code === 'timeout' ? 'La consola no respondió. Verifica que esté encendida y en la misma red.' : err instanceof Error ? err.message : String(err));
    }
    setStatus('idle');
  };

  return (
    <section>
      <h2>Registrar consola</h2>
      <ol className="muted">
        <li>En la PS5: Ajustes → Sistema → Uso a distancia → Vincular dispositivo. Aparece un PIN de 8 dígitos.</li>
        <li>
          Escribe el PIN y tu ID de cuenta PSN (base64). Cómo obtenerlo:{' '}
          <a href="https://chiaki-ng.github.io/chiaki-ng/setup/configuration/" target="_blank" rel="noreferrer">guía de chiaki-ng</a> o{' '}
          <code>scripts/psn-account-id.py</code> del repositorio.
        </li>
      </ol>
      <form className="card form" onSubmit={submit}>
        <label>
          Dirección de la consola
          <input value={address} inputMode="decimal" onChange={(e) => setAddress(e.target.value)} placeholder="192.168.1.2" />
        </label>
        <label>
          PIN
          <input value={pin} inputMode="numeric" autoComplete="off" maxLength={8} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="12345678" />
        </label>
        <label>
          ID de cuenta PSN (base64)
          <input value={account} autoComplete="off" spellCheck={false} onChange={(e) => setAccount(e.target.value)} />
        </label>
        {error && <p className="error">{error}</p>}
        {status === 'done' && <p className="ok">Consola registrada.</p>}
        <div className="actions">
          <button className="primary" type="submit" disabled={status !== 'idle'}>
            {status === 'working' ? 'Registrando…' : 'Registrar'}
          </button>
          <button type="button" onClick={() => navigate('/')}>
            Volver
          </button>
        </div>
      </form>
    </section>
  );
}
