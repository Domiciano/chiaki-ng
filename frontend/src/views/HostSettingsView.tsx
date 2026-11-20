// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Per-console stream settings: its own resolution/FPS/bitrate, or follow the defaults.

import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useConnectionState, useHosts, useSignal } from '../signal/context';
import { SignalError } from '../signal/SignalClient';
import { validateBitrate } from '../validation';
import StreamSettingsFields, { describeQuality, draftFrom, settingsFrom, type QualityDraft } from '../components/StreamSettingsFields';
import type { StreamSettings } from '../types/protocol';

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
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (conn !== 'open') return;
    Promise.all([signal.request<'settings'>({ type: 'settings.get' }), signal.request<'settings'>({ type: 'settings.get', hostId })])
      .then(([d, h]) => {
        setDefaults(d.settings);
        setCustom(!!h.custom);
        setDraft(draftFrom(h.settings));
      })
      .catch((e) => setMsg({ ok: false, text: e instanceof SignalError ? e.message : String(e) }));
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
      navigate('/');
    } catch (e2) {
      setMsg({ ok: false, text: e2 instanceof SignalError ? e2.message : String(e2) });
    }
  };

  const name = host?.nickname || hostId;
  if (!draft || !defaults)
    return msg ? <p className="error">{msg.text}</p> : <p className="muted">Cargando ajustes…</p>;

  return (
    <section>
      <h2>Ajustes de {name}</h2>
      <form className="card form" onSubmit={save}>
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
            Cancelar
          </button>
        </div>
      </form>
    </section>
  );
}
