// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Settings live only on each console (no app-wide settings): stream quality and connection on the
// bridge, and this device's controls for this console (dead zone, vibration, which stat badges
// show) in localStorage. Then forget. The history has its own page.

import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useConnectionState, useHosts, useSignal } from '../signal/context';
import { SignalError } from '../signal/SignalClient';
import { validateBitrate } from '../validation';
import PageHeader from '../components/PageHeader';
import StreamSettingsFields, { draftFrom, settingsFrom, type QualityDraft } from '../components/StreamSettingsFields';
import { STAT_LABEL } from '../components/StatsOverlay';
import { clampDeadzone, loadPrefs, savePrefs, SMOOTH_MARGINS, STAT_KEYS, type LocalPrefs, type StatKey, type Vibration } from '../prefs';
import { canVibrate, firstPad, testVibration } from '../input/GamepadPoller';

export const NO_VIBRATION =
  'Este navegador no puede hacer vibrar el mando. Safari y los demás navegadores de iPhone y iPad no lo permiten; funciona en Chrome o Edge (Android, Windows, Mac) y en Safari de Mac.';

const errText = (e: unknown) => (e instanceof SignalError ? e.message : String(e));

export default function HostSettingsView() {
  const { hostId = '' } = useParams();
  const signal = useSignal();
  const conn = useConnectionState();
  const hosts = useHosts();
  const navigate = useNavigate();
  const host = hosts?.find((h) => h.id === hostId);
  const [draft, setDraft] = useState<QualityDraft | null>(null);
  const [prefs, setPrefs] = useState<LocalPrefs>(() => loadPrefs(localStorage, hostId));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [vibTest, setVibTest] = useState<string | null>(null);
  const [confirmForget, setConfirmForget] = useState(false);
  const [forgetError, setForgetError] = useState<string | null>(null);

  useEffect(() => {
    if (conn !== 'open') return;
    signal
      .request<'settings'>({ type: 'settings.get', hostId })
      .then((h) => setDraft(draftFrom(h.settings)))
      .catch((e) => setMsg({ ok: false, text: errText(e) }));
  }, [signal, conn, hostId]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!draft) return;
    const err = validateBitrate(draft.manual, draft.bitrate); // CA-06.3
    if (err) return setMsg({ ok: false, text: err });
    try {
      const r = await signal.request<'settings'>({ type: 'settings.set', hostId, settings: settingsFrom(draft) });
      setDraft(draftFrom(r.settings));
      savePrefs(prefs, localStorage, hostId);
      setMsg({ ok: true, text: 'Ajustes guardados. Se aplican en la próxima sesión con esta consola.' });
    } catch (e2) {
      setMsg({ ok: false, text: errText(e2) });
    }
  };

  const tryVibration = () => {
    const pad = firstPad();
    if (!pad) setVibTest('No se detecta ningún mando: pulsa un botón del mando y vuelve a probar.');
    else if (!canVibrate(pad)) setVibTest(NO_VIBRATION);
    else {
      testVibration(prefs.vibration);
      setVibTest(prefs.vibration === 'off' ? 'La vibración está apagada.' : 'El mando debería vibrar ahora.');
    }
  };

  const toggleStat = (k: StatKey) =>
    setPrefs((p) => ({ ...p, stats: p.stats.includes(k) ? p.stats.filter((x) => x !== k) : STAT_KEYS.filter((x) => x === k || p.stats.includes(x)) }));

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
  const header = <PageHeader title="Ajustes" subtitle={name} />;
  if (!draft)
    return (
      <section>
        {header}
        {msg ? <p className="error">{msg.text}</p> : <p className="muted">Cargando ajustes…</p>}
      </section>
    );

  return (
    <section>
      {header}

      <form className="form" onSubmit={save}>
        <div className="card form">
          <h3>Calidad y conexión</h3>
          <StreamSettingsFields draft={draft} onChange={setDraft} />
          <label>
            Margen de "Fluidez" en este dispositivo
            <select value={prefs.smoothMarginMs} onChange={(e) => setPrefs({ ...prefs, smoothMarginMs: Number(e.target.value) })}>
              {SMOOTH_MARGINS.map((m) => (
                <option key={m} value={m}>
                  {m} ms{m === 60 ? ' (normal)' : m >= 150 ? ' (Wi-Fi con mucha interferencia)' : ''}
                </option>
              ))}
            </select>
          </label>
          <p className="muted">Solo con prioridad "Fluidez": más margen tapa más tirones del Wi-Fi a cambio de ese mismo retraso.</p>
          <p className="muted">Se aplican al conectar: la resolución no se puede cambiar con la sesión abierta.</p>
          <details className="muted">
            <summary>Cómo bajar la latencia</summary>
            <ul>
              <li>PS5 por cable de red: es lo que más se nota.</li>
              <li>Este dispositivo en Wi-Fi de 5 GHz, cerca del punto de acceso.</li>
              <li>60 FPS, y 720p si la red tiene pérdidas.</li>
              <li>iPhone sin Modo de bajo consumo, y la app de la pantalla de inicio.</li>
            </ul>
          </details>
        </div>

        <div className="card form">
          <h3>Mando en este dispositivo</h3>
          <label>
            Zona muerta de los sticks: {prefs.deadzone.toFixed(2)}
            <input type="range" min={0} max={0.3} step={0.01} value={prefs.deadzone} onChange={(e) => setPrefs({ ...prefs, deadzone: clampDeadzone(Number(e.target.value)) })} />
          </label>
          <label>
            Intensidad de la vibración
            <select value={prefs.vibration} onChange={(e) => setPrefs({ ...prefs, vibration: e.target.value as Vibration })}>
              <option value="off">Apagada</option>
              <option value="weak">Débil</option>
              <option value="normal">Normal</option>
              <option value="strong">Fuerte</option>
            </select>
          </label>
          <div className="inline-form">
            <button type="button" onClick={tryVibration}>
              Probar vibración
            </button>
            {vibTest && <span className="muted">{vibTest}</span>}
          </div>
        </div>

        <div className="card form">
          <h3>Estadísticas en pantalla</h3>
          <p className="muted">Elige qué datos salen como badges sobre el juego. Se abren y cierran con el botón Estadísticas.</p>
          <div className="chip-picker">
            {STAT_KEYS.map((k) => (
              <button type="button" key={k} className={`chip-toggle${prefs.stats.includes(k) ? ' on' : ''}`} aria-pressed={prefs.stats.includes(k)} onClick={() => toggleStat(k)}>
                {STAT_LABEL[k]}
              </button>
            ))}
          </div>
          <label className="row">
            <input type="checkbox" checked={prefs.showStatsOnStart} onChange={(e) => setPrefs({ ...prefs, showStatsOnStart: e.target.checked })} /> Mostrarlas al iniciar
          </label>
        </div>

        {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.text}</p>}
        <div className="actions sticky-save">
          <button className="primary grow" type="submit">
            Guardar
          </button>
        </div>
      </form>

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
