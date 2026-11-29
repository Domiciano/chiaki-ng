// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Ajustes → Cuenta de PlayStation (FS-07, FS-17): sign in for the "internet" connection mode.
// As in chiaki-ng's PSNTokenDialog: Sony's page opens in another tab, and the player pastes the
// address of the blank page it ends on. The password only ever goes to Sony.

import { useEffect, useState, type FormEvent } from 'react';
import { useConnectionState, useSignal } from '../signal/context';
import { SignalError } from '../signal/SignalClient';
import type { PsnDevice } from '../types/protocol';

export const PSN_REDIRECT_PREFIX = 'https://remoteplay.dl.playstation.net/remoteplay/redirect?';

/** Quick check before asking the bridge: the pasted text is Sony's redirect with a code. */
export function looksLikePsnRedirect(text: string): boolean {
  const t = text.trim();
  return t.startsWith(PSN_REDIRECT_PREFIX) && /[?&]code=[^&#\s]+/.test(t);
}

export default function PsnAccount() {
  const signal = useSignal();
  const conn = useConnectionState();
  const [linked, setLinked] = useState<boolean | null>(null);
  const [opened, setOpened] = useState(false);
  const [redirect, setRedirect] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [devices, setDevices] = useState<PsnDevice[] | null>(null);

  useEffect(() => {
    if (conn !== 'open') return;
    signal
      .request<'psn.status'>({ type: 'psn.status' })
      .then((r) => setLinked(r.linked))
      .catch(() => setLinked(false));
  }, [signal, conn]);

  const fail = (e: unknown) => setMsg({ ok: false, text: e instanceof SignalError ? e.message : String(e) });

  const openLogin = async () => {
    setMsg(null);
    // Open the tab inside the click (popup blockers), then point it at Sony's page.
    const tab = window.open('about:blank', '_blank');
    try {
      const r = await signal.request<'psn.login_url'>({ type: 'psn.login_url' });
      if (tab) tab.location.href = r.url;
      else window.location.assign(r.url);
      setOpened(true);
    } catch (e) {
      tab?.close();
      fail(e);
    }
  };

  const link = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!looksLikePsnRedirect(redirect)) {
      setMsg({ ok: false, text: 'Pega la dirección completa de la página en blanco: empieza por https://remoteplay.dl.playstation.net/remoteplay/redirect?' });
      return;
    }
    setBusy(true);
    try {
      await signal.request<'psn.linked'>({ type: 'psn.link', redirectUrl: redirect.trim() }, 30000);
      setLinked(true);
      setRedirect('');
      setOpened(false);
      setMsg({ ok: true, text: 'Sesión de PlayStation iniciada. Ya puedes usar el modo Internet en tus consolas.' });
    } catch (e2) {
      fail(e2);
    } finally {
      setBusy(false);
    }
  };

  const unlink = async () => {
    setMsg(null);
    try {
      const r = await signal.request<'psn.status'>({ type: 'psn.unlink' });
      setLinked(r.linked);
      setDevices(null);
    } catch (e) {
      fail(e);
    }
  };

  const listDevices = async () => {
    setMsg(null);
    setBusy(true);
    try {
      const r = await signal.request<'psn.devices'>({ type: 'psn.devices' }, 30000);
      setDevices(r.devices);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card form">
      <h3>Cuenta de PlayStation</h3>
      <p className="muted">
        Para el modo de conexión <b>Internet</b>, como PS Remote Play fuera de casa. Inicias sesión en la página de Sony; aquí solo se
        guarda el permiso que da Sony, nunca tu contraseña.
      </p>
      {linked === null && <p className="muted">Comprobando…</p>}
      {linked === true && (
        <>
          <p className="ok">Sesión iniciada.</p>
          <div className="actions">
            <button type="button" disabled={busy} onClick={listDevices}>
              Ver mis consolas
            </button>
            <button type="button" disabled={busy} onClick={unlink}>
              Cerrar sesión
            </button>
          </div>
          {devices && (
            <ul>
              {devices.length === 0 && <li className="muted">La cuenta no tiene ningún PS5.</li>}
              {devices.map((d) => (
                <li key={d.duid}>
                  {d.name}
                  {d.remotePlay ? '' : ' · Uso a distancia desactivado en la consola'}
                  {d.hostId ? ' · registrada aquí' : ' · sin registrar aquí'}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {linked === false && (
        <form onSubmit={link}>
          <ol className="muted">
            <li>Pulsa el botón: se abre la página de inicio de sesión de PlayStation en otra pestaña.</li>
            <li>Inicia sesión. Al terminar llegas a una página en blanco (o que dice que no se encontró).</li>
            <li>Copia la dirección completa de esa página y pégala aquí.</li>
          </ol>
          <div className="actions">
            <button type="button" className={opened ? '' : 'primary'} onClick={openLogin}>
              Iniciar sesión en PlayStation
            </button>
          </div>
          <label>
            Dirección de la página en blanco
            <input
              value={redirect}
              onChange={(e) => setRedirect(e.target.value)}
              placeholder="https://remoteplay.dl.playstation.net/remoteplay/redirect?code=…"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <div className="actions">
            <button className="primary" type="submit" disabled={busy || !redirect.trim()}>
              {busy ? 'Comprobando…' : 'Guardar sesión'}
            </button>
          </div>
        </form>
      )}
      {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.text}</p>}
    </div>
  );
}
