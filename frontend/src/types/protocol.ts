// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Signaling protocol (TS-03). Single source of truth for the frontend.

export type HostState = 'ready' | 'standby' | 'unknown';

export interface Host {
  id: string;
  nickname: string;
  address: string;
  state: HostState;
  registered: boolean;
  target: 'ps5' | 'ps4';
  manual: boolean;
  runningApp?: string;
}

export interface StreamSettings {
  resolution: '360p' | '540p' | '720p' | '1080p';
  fps: 30 | 60;
  /** 0 = automatic (preset), else 2000..50000 */
  bitrateKbps: number;
}

export type SessionState = 'connecting' | 'streaming' | 'ended';

// ---- browser -> bridge ----
export type ClientMessage =
  | { type: 'hosts.list' }
  | { type: 'hosts.add'; address: string }
  | { type: 'hosts.remove'; address: string }
  | { type: 'hosts.wake'; hostId: string }
  | { type: 'hosts.forget'; hostId: string }
  | { type: 'regist.start'; address: string; pin: string; psnAccountId: string }
  /** Without hostId: the defaults. With hostId: that console's effective settings. */
  | { type: 'settings.get'; hostId?: string }
  | { type: 'settings.set'; hostId?: string; settings: Partial<StreamSettings> }
  /** The console goes back to following the defaults. */
  | { type: 'settings.reset'; hostId: string }
  | { type: 'session.start'; hostId: string }
  | { type: 'sdp.answer'; sdp: string }
  | { type: 'ice.candidate'; candidate: string; mid: string }
  | { type: 'session.pin'; pin: string }
  | { type: 'session.stop'; sleep: boolean };

// ---- bridge -> browser ----
export type ServerMessage =
  | { type: 'hello'; version: string }
  | { type: 'hosts.updated'; hosts: Host[] }
  | { type: 'hosts.added'; address: string }
  | { type: 'hosts.removed'; address: string }
  | { type: 'hosts.wake_sent'; hostId: string }
  | { type: 'hosts.forgotten'; hostId: string }
  | { type: 'regist.result'; ok: boolean; hostId?: string; error?: string }
  /** `custom` (only with hostId): the console has its own settings instead of the defaults. */
  | { type: 'settings'; settings: StreamSettings; hostId?: string; custom?: boolean }
  | { type: 'session.started'; hostId: string }
  | { type: 'sdp.offer'; sdp: string }
  | { type: 'ice.candidate'; candidate: string; mid: string }
  | { type: 'session.state'; state: SessionState }
  | { type: 'session.pin_request'; incorrect: boolean }
  | { type: 'session.ended'; reason: string; reasonText: string }
  | { type: 'error'; code: string; message: string };

export type WithId<T> = T & { id?: string };

export type ServerMessageType = ServerMessage['type'];
export type MessageOf<T extends ServerMessageType> = Extract<ServerMessage, { type: T }>;

// ---- DataChannel `control` (JSON) ----
export type ControlOut =
  | { type: 'home' }
  | { type: 'idr' }
  | { type: 'keyboard.set_text'; text: string }
  | { type: 'keyboard.accept' }
  | { type: 'keyboard.reject' };

export interface BridgeStats {
  type: 'stats';
  fps: number;
  bitrateKbps: number;
  framesLost: number;
  width: number;
  height: number;
  rttMs?: number;
  tsPath: string; // 'direct' | 'derp:<region>' | 'local' | 'unknown'
  remoteAddress?: string;
}

export type ControlIn =
  | BridgeStats
  | { type: 'rumble'; left: number; right: number }
  | { type: 'keyboard.open'; text: string }
  | { type: 'keyboard.text'; text: string }
  | { type: 'keyboard.close' };
