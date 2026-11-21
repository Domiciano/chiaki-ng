// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Samples the controller every 4 ms (TS-13; requestAnimationFrame would add up to a frame,
// or two in iOS Low Power Mode) and sends the full state over the `input` DataChannel when
// it changes, plus a 50 ms keep-alive (TS-05). Keyboard events send on the event itself.

import { ComboDetector, type ComboAction } from './combos';
import { encodeInputV1, IDLE_STATE, statesEqual, type ControllerState } from './inputCodec';
import { KeyboardFallback } from './keyboardFallback';
import { VIBRATION_SCALE, type InputMode, type Vibration } from '../prefs';
import { DEFAULT_DEADZONE, mapGamepad } from './mapping';

export const KEEPALIVE_MS = 50;
export const SAMPLE_MS = 4;

/** Rumble magnitude after the local intensity (FS-05 R4), clamped to [0, 1]. */
export function scaleRumble(v: number, vibration: Vibration): number {
  return Math.min(1, Math.max(0, (v / 255) * VIBRATION_SCALE[vibration]));
}

export interface PadInfo {
  id: string;
  standard: boolean;
  /** The browser exposes the Vibration API for this pad (not on iPhone/iPad). */
  canVibrate: boolean;
}

type Actuator = { playEffect?: (t: string, p: object) => Promise<unknown>; reset?: () => Promise<unknown> };

/** FS-05 R4: whether the browser can make this pad vibrate (`vibrationActuator`, dual-rumble). */
export function canVibrate(pad: Gamepad | null | undefined): boolean {
  return typeof (pad as (Gamepad & { vibrationActuator?: Actuator }) | null | undefined)?.vibrationActuator?.playEffect === 'function';
}

/** The first connected pad, for Ajustes (test the vibration without a session). */
export function firstPad(): Gamepad | null {
  return (navigator.getGamepads?.() ?? []).find((p): p is Gamepad => !!p) ?? null;
}

/** Ajustes: a short test effect at the chosen intensity. False when the browser can't. */
export function testVibration(vibration: Vibration): boolean {
  const pad = firstPad() as (Gamepad & { vibrationActuator?: Actuator }) | null;
  if (!canVibrate(pad)) return false;
  const m = scaleRumble(200, vibration);
  pad!.vibrationActuator!.playEffect!('dual-rumble', { duration: 400, strongMagnitude: m, weakMagnitude: m })?.catch(() => {});
  return true;
}

export interface PollerOptions {
  send: (buf: ArrayBuffer) => void;
  onCombo?: (a: ComboAction) => void;
  onPadChange?: (pad: PadInfo | null) => void;
  deadzone?: number;
  mode?: InputMode;
  vibration?: Vibration;
}

export function pickGamepad(pads: ReadonlyArray<Gamepad | null>): Gamepad | null {
  const list = pads.filter((p): p is Gamepad => !!p && p.connected);
  return list.find((p) => p.mapping === 'standard') ?? list[0] ?? null;
}

export class GamepadPoller {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastTick = 0;
  /** Measured sampling interval, ms (overlay, TS-13). */
  intervalMs: number | null = null;
  private seq = 0;
  private last: ControllerState = IDLE_STATE;
  private lastSent = 0;
  private paused = false;
  private combos = new ComboDetector();
  private keyboard = new KeyboardFallback();
  private detachKeyboard: (() => void) | null = null;
  private padId: string | null = null;
  deadzone: number;
  private mode: InputMode;
  private touch: ControllerState = IDLE_STATE;

  constructor(private opts: PollerOptions) {
    this.deadzone = opts.deadzone ?? DEFAULT_DEADZONE;
    this.mode = opts.mode ?? 'gamepad';
    this.keyboard.setEnabled(this.mode === 'keyboard');
    this.keyboard.onChange = () => {
      if (this.mode === 'keyboard') this.sample(performance.now());
    };
  }

  /** On-screen controls (touch mode): sent on the event, like the keyboard. */
  setTouchState(state: ControllerState) {
    this.touch = state;
    if (this.mode === 'touch') this.sample(performance.now());
  }

  /** Each mode ignores the other inputs (gamepad, keyboard, touch). */
  setMode(mode: InputMode) {
    this.mode = mode;
    this.keyboard.setEnabled(mode === 'keyboard');
  }

  start() {
    this.detachKeyboard = this.keyboard.attach();
    document.addEventListener('visibilitychange', this.onVisibility);
    this.schedule();
  }

  private schedule() {
    this.timer = setTimeout(this.tick, SAMPLE_MS);
  }

  stop() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.detachKeyboard?.();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.sendState(IDLE_STATE, performance.now());
  }

  private onVisibility = () => {
    if (document.hidden) {
      this.sendState(IDLE_STATE, performance.now()); // release everything once, then pause
      this.paused = true;
    } else {
      this.paused = false;
    }
  };

  private currentPad(): Gamepad | null {
    return pickGamepad(navigator.getGamepads ? navigator.getGamepads() : []);
  }

  private tick = () => {
    this.schedule();
    const now = performance.now();
    if (this.lastTick) {
      const dt = now - this.lastTick;
      this.intervalMs = this.intervalMs === null ? dt : this.intervalMs * 0.9 + dt * 0.1;
    }
    this.lastTick = now;
    this.sample(now);
  };

  private sample(now: number) {
    const pad = this.currentPad();
    const id = pad ? pad.id : null;
    if (id !== this.padId) {
      this.padId = id;
      this.opts.onPadChange?.(pad ? { id: pad.id, standard: pad.mapping === 'standard', canVibrate: canVibrate(pad) } : null);
    }
    if (this.paused) return;
    const raw =
      this.mode === 'keyboard' ? this.keyboard.state() : this.mode === 'touch' ? this.touch : pad ? mapGamepad(pad, this.deadzone) : IDLE_STATE;
    const { state, action } = this.combos.process(raw, now);
    if (action) this.opts.onCombo?.(action);
    if (!statesEqual(state, this.last) || now - this.lastSent >= KEEPALIVE_MS) this.sendState(state, now);
  }

  private sendState(state: ControllerState, now: number) {
    this.last = state;
    this.lastSent = now;
    this.opts.send(encodeInputV1(this.seq, state));
    this.seq = (this.seq + 1) & 0xffff;
  }

  /**
   * `rumble {left, right, source}` from the console (TS-05). Haptics-derived levels arrive
   * every ~30 ms only when they change, so each effect lasts until the next one; a 0/0 stops.
   * No-op without the Vibration API.
   */
  rumble(left: number, right: number, source: 'rumble' | 'haptics' = 'rumble') {
    const pad = this.currentPad() as (Gamepad & { vibrationActuator?: Actuator }) | null;
    const act = pad?.vibrationActuator;
    if (!act) return;
    const vib = this.opts.vibration ?? 'normal';
    const strong = scaleRumble(left, vib), weak = scaleRumble(right, vib);
    if (strong === 0 && weak === 0) {
      act.reset?.()?.catch(() => {});
      return;
    }
    // Haptics levels persist until the next change: a long effect, replaced by the next one.
    const duration = source === 'haptics' ? 5000 : 100;
    act.playEffect?.('dual-rumble', { duration, strongMagnitude: strong, weakMagnitude: weak })?.catch(() => {});
  }
}
