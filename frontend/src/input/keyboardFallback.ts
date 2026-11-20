// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Keyboard fallback when no gamepad is connected (TS-05).

import { Button, IDLE_STATE, type ControllerState } from './inputCodec';

export const KEY_MAP: Readonly<Record<string, number>> = {
  ArrowUp: Button.DPAD_UP,
  ArrowDown: Button.DPAD_DOWN,
  ArrowLeft: Button.DPAD_LEFT,
  ArrowRight: Button.DPAD_RIGHT,
  Enter: Button.CROSS,
  Backspace: Button.MOON,
  Escape: Button.PS,
  Tab: Button.OPTIONS,
};

export class KeyboardFallback {
  private pressed = new Set<string>();
  private onKey = (e: KeyboardEvent) => {
    if (!(e.code in KEY_MAP) && !(e.key in KEY_MAP)) return;
    const k = e.key in KEY_MAP ? e.key : e.code;
    e.preventDefault();
    if (e.type === 'keydown') this.pressed.add(k);
    else this.pressed.delete(k);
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

  state(): ControllerState {
    let buttons = 0;
    this.pressed.forEach((k) => (buttons |= KEY_MAP[k] ?? 0));
    return { ...IDLE_STATE, buttons };
  }
}
