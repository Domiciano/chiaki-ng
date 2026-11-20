// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Gamepad API "standard" mapping -> Chiaki controller state (TS-05).

import { Button, type ControllerState } from './inputCodec';

/** Index in Gamepad.buttons -> Chiaki bit. 6/7 are the analog triggers (handled apart). */
export const STANDARD_BUTTONS: ReadonlyArray<number> = [
  Button.CROSS, // 0
  Button.MOON, // 1
  Button.BOX, // 2
  Button.PYRAMID, // 3
  Button.L1, // 4
  Button.R1, // 5
  0, // 6 L2 (analog)
  0, // 7 R2 (analog)
  Button.SHARE, // 8 Create
  Button.OPTIONS, // 9
  Button.L3, // 10
  Button.R3, // 11
  Button.DPAD_UP, // 12
  Button.DPAD_DOWN, // 13
  Button.DPAD_LEFT, // 14
  Button.DPAD_RIGHT, // 15
  Button.PS, // 16
  Button.TOUCHPAD, // 17
];

export const DEFAULT_DEADZONE = 0.08;

export function axisToInt16(v: number): number {
  const c = Math.max(-1, Math.min(1, Number.isFinite(v) ? v : 0));
  return Math.round(c * 32767);
}

export function triggerToUint8(v: number): number {
  const c = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
  return Math.round(c * 255);
}

/**
 * Radial dead zone: inside the radius the stick is 0; outside, the magnitude is rescaled
 * so movement starts smoothly at the edge (CA-06.4). Y is not inverted: Chiaki follows the
 * SDL convention (down is positive), same as the Gamepad API.
 */
export function applyRadialDeadzone(x: number, y: number, deadzone: number): [number, number] {
  const mag = Math.hypot(x, y);
  if (mag <= deadzone || mag === 0) return [0, 0];
  const scaled = Math.min(1, (mag - deadzone) / (1 - deadzone));
  return [(x / mag) * scaled, (y / mag) * scaled];
}

export interface GamepadLike {
  buttons: ReadonlyArray<{ pressed: boolean; value: number }>;
  axes: ReadonlyArray<number>;
}

export function mapGamepad(gp: GamepadLike, deadzone = DEFAULT_DEADZONE): ControllerState {
  let buttons = 0;
  gp.buttons.forEach((b, i) => {
    const bit = STANDARD_BUTTONS[i];
    if (bit && b.pressed) buttons |= bit;
  });
  const [lx, ly] = applyRadialDeadzone(gp.axes[0] ?? 0, gp.axes[1] ?? 0, deadzone);
  const [rx, ry] = applyRadialDeadzone(gp.axes[2] ?? 0, gp.axes[3] ?? 0, deadzone);
  return {
    buttons,
    l2: triggerToUint8(gp.buttons[6]?.value ?? 0),
    r2: triggerToUint8(gp.buttons[7]?.value ?? 0),
    leftX: axisToInt16(lx),
    leftY: axisToInt16(ly),
    rightX: axisToInt16(rx),
    rightY: axisToInt16(ry),
  };
}
