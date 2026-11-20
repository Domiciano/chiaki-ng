// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Ajustes (FS-06): stream settings on the bridge, dead zone and overlay in localStorage.

import { useEffect, useState, type FormEvent } from 'react';
import { useConnectionState, useSignal } from '../signal/context';
import { SignalError } from '../signal/SignalClient';
import { clampDeadzone, loadPrefs, savePrefs, type LocalPrefs } from '../prefs';
import type { StreamSettings } from '../types/protocol';
import { validateBitrate } from '../validation';

export default function SettingsView() {
  const signal = useSignal();
  const conn = useConnectionState();
  const [settings, setSettings] = useState<StreamSettings | null>(null);
  const [manual, setManual] = useState(false);
  const [bitrate, setBitrate] = useState(10000);
  const [prefs, setPrefs] = useState<LocalPrefs>(loadPrefs);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (conn !== 'open') return;
    signal
      .request<'settings'>({ type: 'settings.get' })
      .then((r) => {
        setSettings(r.settings);
        setManual(r.settings.bitrateKbps > 0);
        if (r.settings.bitrateKbps > 0) setBitrate(r.settings.bitrateKbps);
      })
      .catch(() => {});
  }, [signal, conn]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!settings) return;
    const err = validateBitrate(manual, bitrate); // CA-06.3
    if (err) return setMsg({ ok: false, text: err });
    try {
      const r = await signal.request<'settings'>({ type: 'settings.set', settings: { ...settings, bitrateKbps: manual ? bitrate : 0 } });
      setSettings(r.settings);
      savePrefs(prefs);
      setMsg({ ok: true, text: 'Ajustes guardados. Se aplican en la próxima sesión.' });
    } catch (e2) {
      setMsg({ ok: false, text: e2 instanceof SignalError ? e2.message : String(e2) });
    }
  };

  if (!settings) return <p className="muted">Cargando ajustes…</p>;

  return (
    <section>
      <h2>Ajustes</h2>
      <form className="card form" onSubmit={save}>
        <label>
          Resolución
          <select value={settings.resolution} onChange={(e) => setSettings({ ...settings, resolution: e.target.value as StreamSettings['resolution'] })}>
            <option value="360p">360p</option>
            <option value="540p">540p</option>
            <option value="720p">720p</option>
            <option value="1080p">1080p</option>
          </select>
        </label>
        <label>
          FPS
          <select value={settings.fps} onChange={(e) => setSettings({ ...settings, fps: Number(e.target.value) as 30 | 60 })}>
            <option value={30}>30</option>
            <option value={60}>60</option>
          </select>
        </label>
        <fieldset>
          <legend>Bitrate</legend>
          <label className="row">
            <input type="radio" checked={!manual} onChange={() => setManual(false)} /> Automático según la resolución
          </label>
          <label className="row">
            <input type="radio" checked={manual} onChange={() => setManual(true)} /> Manual
            <input type="number" min={2000} max={50000} step={500} disabled={!manual} value={bitrate} onChange={(e) => setBitrate(Number(e.target.value))} /> kbps
          </label>
        </fieldset>
        <label>
          Zona muerta de los sticks: {prefs.deadzone.toFixed(2)}
          <input type="range" min={0} max={0.3} step={0.01} value={prefs.deadzone} onChange={(e) => setPrefs({ ...prefs, deadzone: clampDeadzone(Number(e.target.value)) })} />
        </label>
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
    </section>
  );
}
