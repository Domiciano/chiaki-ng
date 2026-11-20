// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Reserved shortcuts (TS-05): PS + Options held 1 s toggles stats, PS + Create held 1 s exits.
// While such a combo is held it is not sent to the PS5; PS alone still reaches the console.

import { Button, type ControllerState } from './inputCodec';

export type ComboAction = 'toggleStats' | 'exit';

const COMBOS: Array<{ mask: number; action: ComboAction }> = [
  { mask: Button.PS | Button.OPTIONS, action: 'toggleStats' },
  { mask: Button.PS | Button.SHARE, action: 'exit' },
];
export const COMBO_HOLD_MS = 1000;

export class ComboDetector {
  private active: { mask: number; action: ComboAction; since: number; fired: boolean } | null = null;

  /** Returns the state to send (combo bits stripped) and an action when a hold completes. */
  process(state: ControllerState, now: number): { state: ControllerState; action: ComboAction | null } {
    const hit = COMBOS.find((c) => (state.buttons & c.mask) === c.mask);
    if (!hit) {
      this.active = null;
      return { state, action: null };
    }
    if (!this.active || this.active.mask !== hit.mask) this.active = { ...hit, since: now, fired: false };
    let action: ComboAction | null = null;
    if (!this.active.fired && now - this.active.since >= COMBO_HOLD_MS) {
      this.active.fired = true;
      action = hit.action;
    }
    return { state: { ...state, buttons: state.buttons & ~hit.mask }, action };
  }
}
