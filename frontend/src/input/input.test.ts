// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
import { describe, expect, it } from 'vitest';
import fixtures from '../../../shared/fixtures/input-v1.json';
import { Button, decodeInputV1, encodeInputV1, IDLE_STATE, INPUT_V1_SIZE, type ControllerState } from './inputCodec';
import { applyRadialDeadzone, axisToInt16, mapGamepad, STANDARD_BUTTONS, triggerToUint8, type GamepadLike } from './mapping';
import { ComboDetector, COMBO_HOLD_MS } from './combos';
import { KEY_MAP, KeyboardFallback, keyboardState, STICK_KEYS, TRIGGER_KEYS } from './keyboardFallback';
import { pickGamepad } from './GamepadPoller';
import { dpadMask, STICK_RADIUS_PX, stickAxes, touchState } from './touchControls';

const toHex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const fromHex = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16))).buffer;

describe('inputCodec (shared vectors with the bridge)', () => {
  it('has the documented size and button table', () => {
    expect(fixtures.size).toBe(INPUT_V1_SIZE);
    for (const [name, bit] of Object.entries(fixtures.buttons)) expect(Button[name as keyof typeof Button]).toBe(bit);
  });

  for (const c of fixtures.cases) {
    it(`encodes and decodes ${c.name}`, () => {
      const s = c.state as ControllerState;
      expect(toHex(encodeInputV1(c.seq, s))).toBe(c.hex);
      expect(decodeInputV1(fromHex(c.hex))).toEqual({ seq: c.seq, state: s });
    });
  }

  it('rejects wrong size or version', () => {
    expect(decodeInputV1(new ArrayBuffer(10))).toBeNull();
    const b = encodeInputV1(1, fixtures.cases[0]!.state as ControllerState);
    new DataView(b).setUint8(0, 2);
    expect(decodeInputV1(b)).toBeNull();
  });

  it('wraps the sequence at 16 bits', () => {
    expect(decodeInputV1(encodeInputV1(65536 + 5, fixtures.cases[0]!.state as ControllerState))!.seq).toBe(5);
  });
});

const pad = (pressed: number[] = [], axes: number[] = [0, 0, 0, 0], l2 = 0, r2 = 0): GamepadLike => ({
  buttons: Array.from({ length: 18 }, (_, i) => ({ pressed: pressed.includes(i) || (i === 6 && l2 > 0) || (i === 7 && r2 > 0), value: i === 6 ? l2 : i === 7 ? r2 : pressed.includes(i) ? 1 : 0 })),
  axes,
});

describe('mapping (TS-05)', () => {
  it('maps the standard buttons table', () => {
    expect(STANDARD_BUTTONS).toHaveLength(18);
    expect(mapGamepad(pad([0])).buttons).toBe(Button.CROSS);
    expect(mapGamepad(pad([1])).buttons).toBe(Button.MOON);
    expect(mapGamepad(pad([2])).buttons).toBe(Button.BOX);
    expect(mapGamepad(pad([3])).buttons).toBe(Button.PYRAMID);
    expect(mapGamepad(pad([8, 9])).buttons).toBe(Button.SHARE | Button.OPTIONS);
    expect(mapGamepad(pad([12, 13, 14, 15])).buttons).toBe(Button.DPAD_UP | Button.DPAD_DOWN | Button.DPAD_LEFT | Button.DPAD_RIGHT);
    expect(mapGamepad(pad([16, 17])).buttons).toBe(Button.PS | Button.TOUCHPAD);
  });

  it('turns analog triggers into 0..255, not button bits', () => {
    const s = mapGamepad(pad([], undefined, 1, 0.5));
    expect(s.l2).toBe(255);
    expect(s.r2).toBe(128);
    expect(s.buttons).toBe(0);
  });

  it('converts axes to int16 without inverting Y (SDL convention)', () => {
    expect(axisToInt16(1)).toBe(32767);
    expect(axisToInt16(-1)).toBe(-32767);
    expect(axisToInt16(2)).toBe(32767);
    expect(axisToInt16(NaN)).toBe(0);
    const s = mapGamepad(pad([], [0, 1, 0, -1]), 0);
    expect(s.leftY).toBe(32767); // stick down -> positive
    expect(s.rightY).toBe(-32767);
    expect(triggerToUint8(-1)).toBe(0);
  });

  it('applies a radial dead zone (CA-06.4)', () => {
    expect(applyRadialDeadzone(0.1, 0.1, 0.2)).toEqual([0, 0]); // |v| = 0.14 < 0.2
    expect(mapGamepad(pad([], [0.15, 0, 0, 0]), 0.2).leftX).toBe(0);
    const [x] = applyRadialDeadzone(1, 0, 0.2);
    expect(x).toBeCloseTo(1);
    const [x2] = applyRadialDeadzone(0.6, 0, 0.2);
    expect(x2).toBeCloseTo(0.5); // rescaled from the edge
  });
});

describe('combos (TS-05)', () => {
  const st = (buttons: number): ControllerState => ({ buttons, l2: 0, r2: 0, leftX: 0, leftY: 0, rightX: 0, rightY: 0 });

  it('PS alone still reaches the console', () => {
    const c = new ComboDetector();
    expect(c.process(st(Button.PS), 0)).toEqual({ state: st(Button.PS), action: null });
  });

  it('strips the combo and fires once after holding 1 s', () => {
    const c = new ComboDetector();
    const combo = Button.PS | Button.OPTIONS | Button.CROSS;
    expect(c.process(st(combo), 0)).toEqual({ state: st(Button.CROSS), action: null });
    expect(c.process(st(combo), COMBO_HOLD_MS - 1).action).toBeNull();
    expect(c.process(st(combo), COMBO_HOLD_MS).action).toBe('toggleStats');
    expect(c.process(st(combo), COMBO_HOLD_MS + 500).action).toBeNull();
    expect(c.process(st(0), COMBO_HOLD_MS + 600).action).toBeNull();
  });

  it('PS + Create exits', () => {
    const c = new ComboDetector();
    c.process(st(Button.PS | Button.SHARE), 0);
    expect(c.process(st(Button.PS | Button.SHARE), COMBO_HOLD_MS).action).toBe('exit');
  });
});

describe('keyboard fallback and pad selection', () => {
  it('maps the documented keys (TS-05)', () => {
    expect(KEY_MAP.KeyZ).toBe(Button.L1);
    expect(KEY_MAP.KeyV).toBe(Button.R1);
    expect(KEY_MAP.KeyC).toBe(Button.CROSS);
    expect(KEY_MAP.KeyD).toBe(Button.PYRAMID);
    expect(KEY_MAP.KeyS).toBe(Button.MOON);
    expect(KEY_MAP.KeyX).toBe(Button.BOX);
    expect(KEY_MAP.KeyQ).toBe(Button.L3);
    expect(KEY_MAP.KeyR).toBe(Button.R3);
    expect(KEY_MAP.KeyW).toBe(Button.SHARE);
    expect(KEY_MAP.KeyE).toBe(Button.OPTIONS);
    expect(KEY_MAP.Space).toBe(Button.TOUCHPAD);
    expect(KEY_MAP.Escape).toBe(Button.PS);
    expect([KEY_MAP.Digit1, KEY_MAP.Digit2, KEY_MAP.Digit3, KEY_MAP.Digit4]).toEqual([Button.DPAD_UP, Button.DPAD_DOWN, Button.DPAD_LEFT, Button.DPAD_RIGHT]);
    expect(TRIGGER_KEYS).toEqual({ KeyA: 'l2', KeyF: 'r2' });
    expect(STICK_KEYS.ArrowLeft).toEqual({ stick: 'left', dir: 'left' });
    expect(STICK_KEYS.KeyI).toEqual({ stick: 'right', dir: 'up' });
  });

  it('turns pressed keys into a controller state', () => {
    const s = keyboardState(new Set(['KeyC', 'KeyA', 'ArrowRight', 'KeyI', 'KeyJ']));
    expect(s.buttons).toBe(Button.CROSS);
    expect(s.l2).toBe(255);
    expect(s.r2).toBe(0);
    expect([s.leftX, s.leftY]).toEqual([32767, 0]);
    expect(s.rightY).toBeLessThan(0); // up is negative (SDL convention)
    expect(s.rightX).toBeLessThan(0);
    expect(Math.hypot(s.rightX, s.rightY)).toBeCloseTo(32767, -1); // diagonal on the unit circle
    expect(keyboardState(new Set(['ArrowLeft', 'ArrowRight'])).leftX).toBe(0); // opposite keys cancel
  });

  it('prefers a standard-mapped gamepad', () => {
    const a = { connected: true, mapping: '', id: 'a' } as unknown as Gamepad;
    const b = { connected: true, mapping: 'standard', id: 'b' } as unknown as Gamepad;
    expect(pickGamepad([null, a, b])?.id).toBe('b');
    expect(pickGamepad([a])?.id).toBe('a');
    expect(pickGamepad([null])).toBeNull();
  });
});

describe('keyboard sends on the event (TS-13)', () => {
  it('notifies on press and release, not on auto-repeat', () => {
    const target = new EventTarget();
    const kb = new KeyboardFallback();
    let n = 0;
    kb.onChange = () => n++;
    kb.attach(target as unknown as Window);
    const key = (type: string, code: string, repeat = false) => {
      const e = new Event(type) as Event & { code: string; repeat: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean };
      Object.assign(e, { code, repeat, ctrlKey: false, metaKey: false, altKey: false });
      target.dispatchEvent(e);
    };
    key('keydown', 'KeyC');
    key('keydown', 'KeyC', true);
    expect(n).toBe(1);
    expect(kb.state().buttons).toBe(Button.CROSS);
    key('keyup', 'KeyC');
    expect(n).toBe(2);
    key('keydown', 'KeyP'); // unmapped
    expect(n).toBe(2);
  });
});

describe('touch controls (FS-05 R5)', () => {
  it('maps the D-pad to eight directions with a dead zone', () => {
    expect(dpadMask(0.1, 0)).toBe(0);
    expect(dpadMask(1, 0)).toBe(Button.DPAD_RIGHT);
    expect(dpadMask(0, -1)).toBe(Button.DPAD_UP);
    expect(dpadMask(-0.7, 0.7)).toBe(Button.DPAD_LEFT | Button.DPAD_DOWN);
    expect(dpadMask(-1, -0.05)).toBe(Button.DPAD_LEFT);
  });

  it('clamps the floating stick to its radius', () => {
    expect(stickAxes(0, 0)).toEqual([0, 0]);
    expect(stickAxes(STICK_RADIUS_PX / 2, 0)).toEqual([16384, 0]);
    expect(stickAxes(0, 500)).toEqual([0, 32767]);
    const [x, y] = stickAxes(-500, -500);
    expect(x).toBe(y);
    expect(Math.hypot(x, y)).toBeLessThanOrEqual(32768);
  });

  it('combines every finger into one controller state', () => {
    const s = touchState([
      { kind: 'button', mask: Button.CROSS },
      { kind: 'trigger', side: 'r2' },
      { kind: 'dpad', x: 0, y: 1 },
      { kind: 'stick', side: 'left', dx: -STICK_RADIUS_PX, dy: 0 },
      { kind: 'stick', side: 'right', dx: 0, dy: -STICK_RADIUS_PX },
    ]);
    expect(s).toEqual({ buttons: Button.CROSS | Button.DPAD_DOWN, l2: 0, r2: 255, leftX: -32767, leftY: 0, rightX: 0, rightY: -32767 });
    expect(touchState([])).toEqual(IDLE_STATE);
  });
});
