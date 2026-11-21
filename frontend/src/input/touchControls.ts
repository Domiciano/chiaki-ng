// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// On-screen touch controls (input mode "touch", FS-05 R5): each finger on the overlay is one
// control; the controller state is the combination of every active finger.

import { Button, IDLE_STATE, type ControllerState } from './inputCodec';

/** A stick reaches full deflection this far (CSS px) from where the finger landed. */
export const STICK_RADIUS_PX = 50;
/** D-pad: no direction within this fraction of its radius from the centre. */
export const DPAD_DEADZONE = 0.25;

export type TouchControl =
  | { kind: 'button'; mask: number }
  | { kind: 'trigger'; side: 'l2' | 'r2' }
  /** Position inside the D-pad, -1..1 from its centre (y down). */
  | { kind: 'dpad'; x: number; y: number }
  /** Floating stick: offset in px from where the finger landed (y down). */
  | { kind: 'stick'; side: 'left' | 'right'; dx: number; dy: number };

const AXIS_MAX = 32767;

/** Eight 45° sectors, so diagonals press two directions. */
export function dpadMask(x: number, y: number): number {
  if (Math.hypot(x, y) < DPAD_DEADZONE) return 0;
  const sector = ((Math.round(Math.atan2(y, x) / (Math.PI / 4)) % 8) + 8) % 8;
  return [
    Button.DPAD_RIGHT,
    Button.DPAD_RIGHT | Button.DPAD_DOWN,
    Button.DPAD_DOWN,
    Button.DPAD_DOWN | Button.DPAD_LEFT,
    Button.DPAD_LEFT,
    Button.DPAD_LEFT | Button.DPAD_UP,
    Button.DPAD_UP,
    Button.DPAD_UP | Button.DPAD_RIGHT,
  ][sector]!;
}

/** Offset in px -> int16 axes, clamped to the stick's circle (y down is positive, TS-05). */
export function stickAxes(dx: number, dy: number, radius = STICK_RADIUS_PX): [number, number] {
  const len = Math.hypot(dx, dy);
  const k = len > radius ? radius / len : 1;
  return [Math.round(((dx * k) / radius) * AXIS_MAX), Math.round(((dy * k) / radius) * AXIS_MAX)];
}

/** Knob offset in px, clamped to the circle (for drawing). */
export function clampKnob(dx: number, dy: number, radius = STICK_RADIUS_PX): [number, number] {
  const len = Math.hypot(dx, dy);
  const k = len > radius ? radius / len : 1;
  return [dx * k, dy * k];
}

export function touchState(controls: Iterable<TouchControl>): ControllerState {
  const s = { ...IDLE_STATE };
  for (const c of controls) {
    switch (c.kind) {
      case 'button':
        s.buttons |= c.mask;
        break;
      case 'trigger':
        s[c.side] = 255;
        break;
      case 'dpad':
        s.buttons |= dpadMask(c.x, c.y);
        break;
      case 'stick': {
        const [x, y] = stickAxes(c.dx, c.dy);
        if (c.side === 'left') [s.leftX, s.leftY] = [x, y];
        else [s.rightX, s.rightY] = [x, y];
        break;
      }
    }
  }
  return s;
}
