// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Keyboard as a controller (TS-05), used when the input mode is "keyboard".
// Keys are matched by physical position (KeyboardEvent.code), so the layout (es/us) does
// not matter.

import { Button, IDLE_STATE, type ControllerState } from './inputCodec';

/** Digital buttons. */
export const KEY_MAP: Readonly<Record<string, number>> = {
  KeyZ: Button.L1,
  KeyV: Button.R1,
  KeyC: Button.CROSS,
  KeyD: Button.PYRAMID,
  KeyS: Button.MOON,
  KeyX: Button.BOX,
  KeyQ: Button.L3,
  KeyR: Button.R3,
  KeyW: Button.SHARE, // Create
  KeyE: Button.OPTIONS,
  Space: Button.TOUCHPAD, // click on the touch pad
  Escape: Button.PS,
  Digit1: Button.DPAD_UP,
  Digit2: Button.DPAD_DOWN,
  Digit3: Button.DPAD_LEFT,
  Digit4: Button.DPAD_RIGHT,
  Numpad1: Button.DPAD_UP,
  Numpad2: Button.DPAD_DOWN,
  Numpad3: Button.DPAD_LEFT,
  Numpad4: Button.DPAD_RIGHT,
};

/** Analog triggers, fully pressed while the key is down. */
export const TRIGGER_KEYS: Readonly<Record<string, 'l2' | 'r2'>> = { KeyA: 'l2', KeyF: 'r2' };

type Dir = 'up' | 'down' | 'left' | 'right';
/** Sticks: full deflection in the pressed direction. */
export const STICK_KEYS: Readonly<Record<string, { stick: 'left' | 'right'; dir: Dir }>> = {
  ArrowUp: { stick: 'left', dir: 'up' },
  ArrowDown: { stick: 'left', dir: 'down' },
  ArrowLeft: { stick: 'left', dir: 'left' },
  ArrowRight: { stick: 'left', dir: 'right' },
  KeyI: { stick: 'right', dir: 'up' },
  KeyK: { stick: 'right', dir: 'down' },
  KeyJ: { stick: 'right', dir: 'left' },
  KeyL: { stick: 'right', dir: 'right' },
};

export function isMappedKey(code: string): boolean {
  return code in KEY_MAP || code in TRIGGER_KEYS || code in STICK_KEYS;
}

const AXIS_MAX = 32767;

/** Pressed directions -> int16 axes. Y down is positive (SDL convention, TS-05); diagonals on the unit circle. */
export function stickFromKeys(up: boolean, down: boolean, left: boolean, right: boolean): [number, number] {
  const x = (right ? 1 : 0) - (left ? 1 : 0);
  const y = (down ? 1 : 0) - (up ? 1 : 0);
  const scale = x !== 0 && y !== 0 ? Math.SQRT1_2 : 1;
  return [Math.round(x * scale * AXIS_MAX), Math.round(y * scale * AXIS_MAX)];
}

export function keyboardState(pressed: ReadonlySet<string>): ControllerState {
  let buttons = 0;
  const s = { ...IDLE_STATE };
  const dirs = { left: new Set<Dir>(), right: new Set<Dir>() };
  pressed.forEach((code) => {
    buttons |= KEY_MAP[code] ?? 0;
    const t = TRIGGER_KEYS[code];
    if (t) s[t] = 255;
    const st = STICK_KEYS[code];
    if (st) dirs[st.stick].add(st.dir);
  });
  const d = (k: 'left' | 'right') => dirs[k];
  [s.leftX, s.leftY] = stickFromKeys(d('left').has('up'), d('left').has('down'), d('left').has('left'), d('left').has('right'));
  [s.rightX, s.rightY] = stickFromKeys(d('right').has('up'), d('right').has('down'), d('right').has('left'), d('right').has('right'));
  return { ...s, buttons };
}

function isTextTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

export class KeyboardFallback {
  private pressed = new Set<string>();
  private enabled = true;
  /** Called after a mapped key changes, so the poller sends on the event (TS-13). */
  onChange: (() => void) | null = null;
  private onKey = (e: KeyboardEvent) => {
    if (!this.enabled || !isMappedKey(e.code)) return;
    if (e.type === 'keyup') {
      if (this.pressed.delete(e.code)) this.onChange?.();
      return;
    }
    // Typing in a dialog (PIN, on-screen keyboard text) or a browser shortcut: not a button.
    if (isTextTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault(); // Space would click the focused button, arrows would scroll
    if (e.repeat && this.pressed.has(e.code)) return;
    this.pressed.add(e.code);
    this.onChange?.();
  };
  private onBlur = () => this.pressed.clear();

  attach(target: Window = window) {
    target.addEventListener('keydown', this.onKey);
    target.addEventListener('keyup', this.onKey);
    target.addEventListener('blur', this.onBlur);
    return () => {
      target.removeEventListener('keydown', this.onKey);
      target.removeEventListener('keyup', this.onKey);
      target.removeEventListener('blur', this.onBlur);
    };
  }

  /** Off in gamepad mode: keys are left alone (no preventDefault) and nothing is pressed. */
  setEnabled(on: boolean) {
    this.enabled = on;
    if (!on) this.pressed.clear();
  }

  state(): ControllerState {
    return keyboardState(this.pressed);
  }
}
