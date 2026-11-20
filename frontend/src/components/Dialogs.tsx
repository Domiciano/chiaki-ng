// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// In-stream dialogs (TS-04): login PIN, PS5 on-screen keyboard and exit.

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

function Modal({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal">
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}

export function PinDialog({ incorrect, onSubmit, onCancel }: { incorrect: boolean; onSubmit: (pin: string) => void; onCancel: () => void }) {
  const [pin, setPin] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (/^\d{4}$/.test(pin)) onSubmit(pin);
  };
  return (
    <Modal title="PIN de inicio de sesión de la PS5">
      <form onSubmit={submit} className="form">
        {incorrect && <p className="error">PIN incorrecto. Inténtalo de nuevo.</p>}
        <input ref={ref} inputMode="numeric" maxLength={4} autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
        <div className="actions">
          <button className="primary" type="submit" disabled={pin.length !== 4}>
            Enviar
          </button>
          <button type="button" onClick={onCancel}>
            Salir
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function KeyboardDialog({ text, onChange, onAccept, onReject }: { text: string; onChange: (t: string) => void; onAccept: () => void; onReject: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <Modal title="Teclado de la PS5">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          onAccept();
        }}
      >
        <input ref={ref} value={text} onChange={(e) => onChange(e.target.value)} />
        <div className="actions">
          <button className="primary" type="submit">
            Aceptar
          </button>
          <button type="button" onClick={onReject}>
            Cancelar
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ExitDialog({ onStop, onSleep, onCancel }: { onStop: () => void; onSleep: () => void; onCancel: () => void }) {
  return (
    <Modal title="Salir del stream">
      <div className="actions vertical">
        <button className="primary" onClick={onStop}>
          Salir
        </button>
        <button onClick={onSleep}>Salir y poner la PS5 en reposo</button>
        <button onClick={onCancel}>Seguir jugando</button>
      </div>
    </Modal>
  );
}
