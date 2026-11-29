// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Ajustes (FS-06): default stream settings on the bridge (consoles without their own use
// these), dead zone and overlay in localStorage.

import { useEffect, useState, type FormEvent } from 'react';
import { useConnectionState, useSignal } from '../signal/context';
import { SignalError } from '../signal/SignalClient';
import { clampDeadzone, loadPrefs, savePrefs, type LocalPrefs, type Vibration } from '../prefs';
import { validateBitrate } from '../validation';
import { canVibrate, firstPad, testVibration } from '../input/GamepadPoller';
import StreamSettingsFields, { draftFrom, settingsFrom, type QualityDraft } from '../components/StreamSettingsFields';
import PsnAccount from '../components/PsnAccount';

export const NO_VIBRATION =
  'Este navegador no puede hacer vibrar el mando. Safari y los demás navegadores de iPhone y iPad no lo permiten; funciona en Chrome o Edge (Android, Windows, Mac) y en Safari de Mac.';

export default function SettingsView() {
  const signal = useSignal();
  const conn = useConnectionState();
  const [draft, setDraft] = useState<QualityDraft | null>(null);
  const [prefs, setPrefs] = useState<LocalPrefs>(loadPrefs);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [vibTest, setVibTest] = useState<string | null>(null);

  const tryVibration = () => {
    const pad = firstPad();
    if (!pad) setVibTest('No se detecta ningún mando: pulsa un botón del mando y vuelve a probar.');
    else if (!canVibrate(pad)) setVibTest(NO_VIBRATION);
    else {
      testVibration(prefs.vibration);
      setVibTest(prefs.vibration === 'off' ? 'La vibración está apagada.' : 'El mando debería vibrar ahora.');
    }
  };

  useEffect(() => {
    if (conn !== 'open') return;
    signal
      .request<'settings'>({ type: 'settings.get' })
      .then((r) => setDraft(draftFrom(r.settings)))
      .catch(() => {});
  }, [signal, conn]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!draft) return;
    const err = validateBitrate(draft.manual, draft.bitrate); // CA-06.3
    if (err) return setMsg({ ok: false, text: err });
    try {
      const r = await signal.request<'settings'>({ type: 'settings.set', settings: settingsFrom(draft) });
      setDraft(draftFrom(r.settings));
      savePrefs(prefs);
      setMsg({ ok: true, text: 'Ajustes guardados. Se aplican en la próxima sesión.' });
    } catch (e2) {
      setMsg({ ok: false, text: e2 instanceof SignalError ? e2.message : String(e2) });
    }
  };

  if (!draft) return <p className="muted">Cargando ajustes…</p>;

  return (
    <section>
      <h2>Ajustes</h2>
      <form className="card form" onSubmit={save}>
        <h3>Calidad por defecto</h3>
        <p className="muted">Para las consolas sin ajustes propios. Cada consola puede tener los suyos desde su botón Ajustes en Consolas.</p>
        <StreamSettingsFields draft={draft} onChange={setDraft} />
        <h3>Este dispositivo</h3>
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
        <details className="muted">
          <summary>Cómo bajar la latencia</summary>
          <ul>
            <li>PS5 por cable de red: es lo que más se nota.</li>
            <li>Este dispositivo en Wi-Fi de 5 GHz, cerca del punto de acceso.</li>
            <li>60 FPS, y 720p si la red tiene pérdidas.</li>
            <li>iPhone sin Modo de bajo consumo, y la app de la pantalla de inicio.</li>
          </ul>
        </details>
        <label className="row">
          <input type="checkbox" checked={prefs.showStatsOnStart} onChange={(e) => setPrefs({ ...prefs, showStatsOnStart: e.target.checked })} /> Mostrar estadísticas al iniciar
        </label>
        {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.text}</p>}
        <div className="actions">
          <button className="primary" type="submit">
            Guardar
          </button>
        </div>
      </form>
      <PsnAccount />
    </section>
  );
}
