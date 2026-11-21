// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Transparent on-screen controller over the video (FS-05 R5). Buttons are fixed; the sticks
// float: a finger anywhere else on the left half is the left stick, on the right half the right
// stick. The layer takes every touch, so no pinch, zoom, scroll or callout starts on it.

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Button, type ControllerState } from '../input/inputCodec';
import { clampKnob, STICK_RADIUS_PX, touchState, type TouchControl } from '../input/touchControls';

interface Finger {
  control: TouchControl;
  /** stick: where the finger landed, relative to the layer */
  ox: number;
  oy: number;
  /** dpad: its centre and radius on screen */
  cx: number;
  cy: number;
  r: number;
}

function controlFor(target: Element | null): TouchControl | null {
  const el = target?.closest('[data-tc]') as HTMLElement | null;
  const tc = el?.dataset.tc;
  if (!tc) return null;
  if (tc === 'l2' || tc === 'r2') return { kind: 'trigger', side: tc };
  if (tc === 'dpad') return { kind: 'dpad', x: 0, y: 0 };
  return { kind: 'button', mask: Number(tc) };
}

const B = (props: { mask: number; label: string; className: string }) => (
  <div className={`tc-btn ${props.className}`} data-tc={props.mask}>
    {props.label}
  </div>
);

export default function TouchControls({ onState }: { onState: (s: ControllerState) => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const fingers = useRef(new Map<number, Finger>());
  const [, redraw] = useState(0);

  // iOS: stop pinch-zoom, double-tap zoom, scrolling, the magnifier and text selection from
  // starting on the layer (pointer events alone don't cancel them). Needs a non-passive listener.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const block = (e: Event) => e.preventDefault();
    el.addEventListener('touchstart', block, { passive: false });
    el.addEventListener('touchmove', block, { passive: false });
    el.addEventListener('contextmenu', block);
    return () => {
      el.removeEventListener('touchstart', block);
      el.removeEventListener('touchmove', block);
      el.removeEventListener('contextmenu', block);
    };
  }, []);

  // Release everything when the layer goes away (mode change, end of session).
  useEffect(() => () => onState(touchState([])), [onState]);

  const publish = () => {
    onState(touchState([...fingers.current.values()].map((f) => f.control)));
    redraw((n) => n + 1);
  };

  const update = (f: Finger, e: ReactPointerEvent) => {
    const c = f.control;
    const box = rootRef.current!.getBoundingClientRect();
    if (c.kind === 'dpad') {
      c.x = (e.clientX - f.cx) / f.r;
      c.y = (e.clientY - f.cy) / f.r;
    } else if (c.kind === 'stick') {
      c.dx = e.clientX - box.left - f.ox;
      c.dy = e.clientY - box.top - f.oy;
    }
  };

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation(); // not toolbar activity (FS-04 R6)
    const box = e.currentTarget.getBoundingClientRect();
    let control = controlFor(e.target as Element);
    let cx = 0, cy = 0, r = 1;
    if (control?.kind === 'dpad') {
      const d = (e.target as Element).closest('[data-tc]')!.getBoundingClientRect();
      cx = d.left + d.width / 2;
      cy = d.top + d.height / 2;
      r = d.width / 2;
    }
    if (!control) {
      const side = e.clientX - box.left < box.width / 2 ? 'left' : 'right';
      // one finger per stick: a second one on the same side is ignored
      if ([...fingers.current.values()].some((f) => f.control.kind === 'stick' && f.control.side === side)) return;
      control = { kind: 'stick', side, dx: 0, dy: 0 };
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const f: Finger = { control, ox: e.clientX - box.left, oy: e.clientY - box.top, cx, cy, r };
    fingers.current.set(e.pointerId, f);
    update(f, e);
    publish();
  };

  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const f = fingers.current.get(e.pointerId);
    if (!f || f.control.kind === 'button' || f.control.kind === 'trigger') return;
    e.preventDefault();
    update(f, e);
    publish();
  };

  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (fingers.current.delete(e.pointerId)) publish();
  };

  const active = [...fingers.current.values()];
  const pressed = touchState(active.map((f) => f.control));
  const on = (mask: number) => (pressed.buttons & mask) !== 0;
  const cls = (mask: number) => (on(mask) ? ' on' : '');

  return (
    <div
      className="touch-controls"
      ref={rootRef}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      aria-label="Controles táctiles"
    >
      <div className={`tc-btn tc-shoulder tc-l2${pressed.l2 ? ' on' : ''}`} data-tc="l2">L2</div>
      <B mask={Button.L1} label="L1" className={`tc-shoulder tc-l1${cls(Button.L1)}`} />
      <div className={`tc-btn tc-shoulder tc-r2${pressed.r2 ? ' on' : ''}`} data-tc="r2">R2</div>
      <B mask={Button.R1} label="R1" className={`tc-shoulder tc-r1${cls(Button.R1)}`} />

      <div className="tc-dpad" data-tc="dpad">
        <span className={`tc-arrow up${cls(Button.DPAD_UP)}`} />
        <span className={`tc-arrow down${cls(Button.DPAD_DOWN)}`} />
        <span className={`tc-arrow left${cls(Button.DPAD_LEFT)}`} />
        <span className={`tc-arrow right${cls(Button.DPAD_RIGHT)}`} />
      </div>

      <div className="tc-face">
        <B mask={Button.PYRAMID} label="△" className={`tc-round top${cls(Button.PYRAMID)}`} />
        <B mask={Button.BOX} label="□" className={`tc-round left${cls(Button.BOX)}`} />
        <B mask={Button.MOON} label="○" className={`tc-round right${cls(Button.MOON)}`} />
        <B mask={Button.CROSS} label="✕" className={`tc-round bottom${cls(Button.CROSS)}`} />
      </div>

      <div className="tc-center">
        <div className="tc-row">
          <B mask={Button.SHARE} label="Create" className={`tc-small${cls(Button.SHARE)}`} />
          <B mask={Button.TOUCHPAD} label="Panel" className={`tc-small tc-pad${cls(Button.TOUCHPAD)}`} />
          <B mask={Button.OPTIONS} label="Options" className={`tc-small${cls(Button.OPTIONS)}`} />
        </div>
        <div className="tc-row">
          <B mask={Button.L3} label="L3" className={`tc-small${cls(Button.L3)}`} />
          <B mask={Button.R3} label="R3" className={`tc-small${cls(Button.R3)}`} />
        </div>
      </div>

      {active.map((f, i) => {
        if (f.control.kind !== 'stick') return null;
        const [kx, ky] = clampKnob(f.control.dx, f.control.dy);
        return (
          <div key={i} className="tc-stick" style={{ left: f.ox - STICK_RADIUS_PX, top: f.oy - STICK_RADIUS_PX, width: STICK_RADIUS_PX * 2, height: STICK_RADIUS_PX * 2 }}>
            <span className="tc-knob" style={{ transform: `translate(${kx}px, ${ky}px)` }} />
          </div>
        );
      })}
    </div>
  );
}
