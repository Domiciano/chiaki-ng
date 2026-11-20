// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// DataChannel `input` message, binary v1, 56 bytes little-endian (TS-03).

export const INPUT_V1_SIZE = 56;
export const INPUT_V1_VERSION = 1;

/** ChiakiControllerButton bits (lib/include/chiaki/controller.h). */
export const Button = {
  CROSS: 1 << 0,
  MOON: 1 << 1,
  BOX: 1 << 2,
  PYRAMID: 1 << 3,
  DPAD_LEFT: 1 << 4,
  DPAD_RIGHT: 1 << 5,
  DPAD_UP: 1 << 6,
  DPAD_DOWN: 1 << 7,
  L1: 1 << 8,
  R1: 1 << 9,
  L3: 1 << 10,
  R3: 1 << 11,
  OPTIONS: 1 << 12,
  SHARE: 1 << 13,
  TOUCHPAD: 1 << 14,
  PS: 1 << 15,
} as const;

export interface ControllerState {
  buttons: number;
  l2: number; // 0..255
  r2: number;
  leftX: number; // int16
  leftY: number;
  rightX: number;
  rightY: number;
}

export const IDLE_STATE: ControllerState = Object.freeze({ buttons: 0, l2: 0, r2: 0, leftX: 0, leftY: 0, rightX: 0, rightY: 0 });

export function encodeInputV1(seq: number, s: ControllerState): ArrayBuffer {
  const buf = new ArrayBuffer(INPUT_V1_SIZE);
  const v = new DataView(buf);
  v.setUint8(0, INPUT_V1_VERSION);
  v.setUint16(2, seq & 0xffff, true);
  v.setUint32(4, s.buttons >>> 0, true);
  v.setUint8(8, s.l2);
  v.setUint8(9, s.r2);
  v.setInt16(10, s.leftX, true);
  v.setInt16(12, s.leftY, true);
  v.setInt16(14, s.rightX, true);
  v.setInt16(16, s.rightY, true);
  // 20..43 motion (zero until v0.3.0); 44.. touches, id -1 = none
  v.setInt8(44, -1);
  v.setInt8(50, -1);
  return buf;
}

export function decodeInputV1(buf: ArrayBuffer): { seq: number; state: ControllerState } | null {
  if (buf.byteLength !== INPUT_V1_SIZE) return null;
  const v = new DataView(buf);
  if (v.getUint8(0) !== INPUT_V1_VERSION) return null;
  return {
    seq: v.getUint16(2, true),
    state: {
      buttons: v.getUint32(4, true),
      l2: v.getUint8(8),
      r2: v.getUint8(9),
      leftX: v.getInt16(10, true),
      leftY: v.getInt16(12, true),
      rightX: v.getInt16(14, true),
      rightY: v.getInt16(16, true),
    },
  };
}

export function statesEqual(a: ControllerState, b: ControllerState): boolean {
  return a.buttons === b.buttons && a.l2 === b.l2 && a.r2 === b.r2 && a.leftX === b.leftX && a.leftY === b.leftY && a.rightX === b.rightX && a.rightY === b.rightY;
}
