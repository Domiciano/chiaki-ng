// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Per-console page: stream settings (own or the defaults), data usage with the session history, and forget.

import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useConnectionState, useHosts, useSignal } from '../signal/context';
import { SignalError } from '../signal/SignalClient';
import { validateBitrate } from '../validation';
import UsageCard from '../components/UsageCard';
import StreamSettingsFields, { describeQuality, draftFrom, settingsFrom, type QualityDraft } from '../components/StreamSettingsFields';
import type { HostUsage, Network, StreamSettings } from '../types/protocol';

const errText = (e: unknown) => (e instanceof SignalError ? e.message : String(e));

export default function HostSettingsView() {
  const { hostId = '' } = useParams();
  const signal = useSignal();
  const conn = useConnectionState();
  const hosts = useHosts();
  const navigate = useNavigate();
  const host = hosts?.find((h) => h.id === hostId);
  const [defaults, setDefaults] = useState<StreamSettings | null>(null);
  const [custom, setCustom] = useState(false);
  const [draft, setDraft] = useState<QualityDraft | null>(null);
  const [usage, setUsage] = useState<HostUsage | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmForget, setConfirmForget] = useState(false);
  const [forgetError, setForgetError] = useState<string | null>(null);

  useEffect(() => {
    if (conn !== 'open') return;
    Promise.all([
      signal.request<'settings'>({ type: 'settings.get' }),
      signal.request<'settings'>({ type: 'settings.get', hostId }),
      signal.request<'usage'>({ type: 'usage.get', hostId }),
    ])
      .then(([d, h, u]) => {
        setDefaults(d.settings);
        setCustom(!!h.custom);
        setDraft(draftFrom(h.settings));
        setUsage(u);
      })
      .catch((e) => setMsg({ ok: false, text: errText(e) }));
  }, [signal, conn, hostId]);

  const toggleCustom = (on: boolean) => {
    setCustom(on);
    // Start the console's own settings from what it uses now (the defaults).
    if (on && !custom && defaults) setDraft(draftFrom(defaults));
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!draft) return;
    try {
      if (custom) {
        const err = validateBitrate(draft.manual, draft.bitrate);
        if (err) return setMsg({ ok: false, text: err });
        await signal.request<'settings'>({ type: 'settings.set', hostId, settings: settingsFrom(draft) });
      } else {
        await signal.request<'settings'>({ type: 'settings.reset', hostId });
      }
      setMsg({ ok: true, text: 'Ajustes guardados. Se aplican en la próxima sesión con esta consola.' });
    } catch (e2) {
      setMsg({ ok: false, text: errText(e2) });
    }
  };

  const resetUsage = async () => {
    try {
      setUsage(await signal.request<'usage'>({ type: 'usage.reset', hostId }));
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    }
  };

  const tag = async (sessionId: number, network: Network) => {
    try {
      setUsage(await signal.request<'usage'>({ type: 'usage.tag', hostId, sessionId, network }));
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    }
  };

  const forget = async () => {
    setForgetError(null);
    try {
      await signal.request({ type: 'hosts.forget', hostId });
      navigate('/');
    } catch (e) {
      setConfirmForget(false);
      setForgetError(errText(e));
    }
  };

  const name = host?.nickname || hostId;
  if (!draft || !defaults || !usage) return msg ? <p className="error">{msg.text}</p> : <p className="muted">Cargando ajustes…</p>;

  return (
    <section>
      <h2>{name}</h2>

      <form className="card form" onSubmit={save}>
        <h3>Calidad</h3>
        <label className="row">
          <input type="radio" checked={!custom} onChange={() => toggleCustom(false)} /> Usar los ajustes por defecto
          <span className="muted">({describeQuality(defaults)})</span>
        </label>
        <label className="row">
          <input type="radio" checked={custom} onChange={() => toggleCustom(true)} /> Ajustes propios para esta consola
        </label>
        <StreamSettingsFields draft={custom ? draft : draftFrom(defaults)} onChange={setDraft} disabled={!custom} />
        <p className="muted">Se aplican al conectar: la resolución no se puede cambiar con la sesión abierta.</p>
        {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.text}</p>}
        <div className="actions">
          <button className="primary" type="submit">
            Guardar
          </button>
          <button type="button" onClick={() => navigate('/')}>
            Volver
          </button>
        </div>
      </form>

      <UsageCard usage={usage} onTag={(id, n) => void tag(id, n)} onReset={() => void resetUsage()} />

      <div className="card danger-zone">
        <h3>Olvidar consola</h3>
        <p className="muted">
          Borra el registro de {name} en el puente, sus ajustes y su consumo. Para volver a usarla habrá que registrarla otra vez con
          el PIN de la PS5.
        </p>
        {forgetError && <p className="error">{forgetError}</p>}
        <div className="actions">
          {confirmForget ? (
            <>
              <button className="danger" onClick={() => void forget()}>
                Sí, olvidar {name}
              </button>
              <button onClick={() => setConfirmForget(false)}>Cancelar</button>
            </>
          ) : (
            <button onClick={() => setConfirmForget(true)}>Olvidar consola…</button>
          )}
        </div>
      </div>
    </section>
  );
}
