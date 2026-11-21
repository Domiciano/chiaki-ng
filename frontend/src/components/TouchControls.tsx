// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Transparent on-screen controller over the video (FS-05 R5). Like a DualSense held in both
// hands: the sticks sit at the bottom corners, the D-pad (left) and the face buttons (right)
// above them, L1/L2 and R1/R2 on top. The layer takes every touch, so no pinch, zoom, scroll
// or callout starts on it; touches on empty areas do nothing.

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Button, type ControllerState } from '../input/inputCodec';
import { clampKnob, touchState, type TouchControl } from '../input/touchControls';

interface Finger {
  control: TouchControl;
  /** dpad and sticks: the element's centre on screen, and the D-pad's radius */
  cx: number;
  cy: number;
  r: number;
}

function controlFor(el: HTMLElement): TouchControl {
  const tc = el.dataset.tc!;
  if (tc === 'l2' || tc === 'r2') return { kind: 'trigger', side: tc };
  if (tc === 'dpad') return { kind: 'dpad', x: 0, y: 0 };
  if (tc === 'lstick' || tc === 'rstick') return { kind: 'stick', side: tc === 'lstick' ? 'left' : 'right', dx: 0, dy: 0 };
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

  const publish = () => {
    onState(touchState([...fingers.current.values()].map((f) => f.control)));
    redraw((n) => n + 1);
  };
  const publishRef = useRef(publish);
  publishRef.current = publish;

  // Release everything when the layer goes away (mode change, end of session).
  useEffect(() => () => onState(touchState([])), [onState]);

  // iOS sometimes loses a finger's pointerup/pointercancel (system gesture, notification,
  // capture lost), which left a stick stuck. Safety nets: when no finger is on the screen any
  // more (touch events still report it) or the page loses focus, release everything.
  useEffect(() => {
    const releaseAll = () => {
      if (fingers.current.size === 0) return;
      fingers.current.clear();
      publishRef.current();
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length === 0) releaseAll();
    };
    const onVisibility = () => {
      if (document.hidden) releaseAll();
    };
    window.addEventListener('touchend', onTouchEnd, true);
    window.addEventListener('touchcancel', onTouchEnd, true);
    window.addEventListener('blur', releaseAll);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('touchend', onTouchEnd, true);
      window.removeEventListener('touchcancel', onTouchEnd, true);
      window.removeEventListener('blur', releaseAll);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const update = (f: Finger, e: ReactPointerEvent) => {
    const c = f.control;
    if (c.kind === 'dpad') {
      c.x = (e.clientX - f.cx) / f.r;
      c.y = (e.clientY - f.cy) / f.r;
    } else if (c.kind === 'stick') {
      c.dx = e.clientX - f.cx;
      c.dy = e.clientY - f.cy;
    }
  };

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation(); // not toolbar activity (FS-04 R6)
    const el = (e.target as Element).closest('[data-tc]') as HTMLElement | null;
    if (!el) return; // empty area
    const control = controlFor(el);
    // One finger per stick: a new touch on a stick takes it over, so a finger whose release
    // was lost can always be replaced by touching the stick again.
    if (control.kind === 'stick') {
      for (const [id, f] of fingers.current) if (f.control.kind === 'stick' && f.control.side === control.side) fingers.current.delete(id);
    }
    const box = el.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    const f: Finger = { control, cx: box.left + box.width / 2, cy: box.top + box.height / 2, r: box.width / 2 };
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

  const active = [...fingers.current.values()].map((f) => f.control);
  const pressed = touchState(active);
  const cls = (mask: number) => ((pressed.buttons & mask) !== 0 ? ' on' : '');
  const knob = (side: 'left' | 'right') => {
    const s = active.find((c): c is Extract<TouchControl, { kind: 'stick' }> => c.kind === 'stick' && c.side === side);
    const [x, y] = s ? clampKnob(s.dx, s.dy) : [0, 0];
    return (
      <div className={`tc-stick tc-${side}stick${s ? ' on' : ''}`} data-tc={`${side[0]}stick`}>
        <span className="tc-knob" style={{ transform: `translate(${x}px, ${y}px)` }} />
      </div>
    );
  };

  return (
    <div className="touch-controls" ref={rootRef} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} aria-label="Controles táctiles">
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

      {knob('left')}
      {knob('right')}

      <div className="tc-center">
        <div className="tc-row">
          <B mask={Button.SHARE} label="Create" className={`tc-small${cls(Button.SHARE)}`} />
          <B mask={Button.OPTIONS} label="Options" className={`tc-small${cls(Button.OPTIONS)}`} />
        </div>
        <div className="tc-row">
          <B mask={Button.TOUCHPAD} label="Panel" className={`tc-small tc-pad${cls(Button.TOUCHPAD)}`} />
        </div>
        <div className="tc-row">
          <B mask={Button.L3} label="L3" className={`tc-small${cls(Button.L3)}`} />
          <B mask={Button.R3} label="R3" className={`tc-small${cls(Button.R3)}`} />
        </div>
      </div>
    </div>
  );
}
