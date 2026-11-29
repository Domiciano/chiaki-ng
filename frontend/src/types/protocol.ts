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
  /** FS-17: the console's connection mode (bridges with TS-19). */
  connectionMode?: ConnectionMode;
}

export interface StreamSettings {
  resolution: '360p' | '540p' | '720p' | '1080p';
  fps: 30 | 60;
  /** 0 = automatic (preset), else 2000..50000 */
  bitrateKbps: number;
  /** TS-13: "low" renders frames as soon as they are decoded (playout-delay 0/0); "balanced" asks the
   *  browser for a minimal buffer that still grows with jitter; "smooth" keeps the browser's buffer and
   *  lip-syncs audio and video. */
  latencyMode: LatencyMode;
  /** FS-17: how this console is reached. Absent from bridges older than TS-19. */
  connectionMode?: ConnectionMode;
  /** Internet mode: chiaki-ng's port guessing, for strict NATs (mobile data). */
  portGuessing?: boolean;
}

/** A PS5 of the PlayStation account (`psn.devices`). */
export interface PsnDevice {
  duid: string;
  name: string;
  remotePlay: boolean;
  /** The registered console with the same name, if any. */
  hostId?: string;
}

export type LatencyMode = 'low' | 'balanced' | 'smooth';

/** FS-17, TS-19: "lan" home network, "tailscale" through the tunnel, "internet" PSN; "auto" tries in order. */
export type ConnectionMode = 'auto' | 'lan' | 'tailscale' | 'internet';

export type SessionState = 'connecting' | 'streaming' | 'ended';

export type Network = 'wifi' | 'mobile';

/** Bytes split by the network the player said each session used. */
export interface UsageTotals {
  bytes: number;
  wifi: number;
  mobile: number;
  /** Sessions nobody answered "Wi-Fi o datos" for. */
  unknown: number;
  sessions: number;
}

/** One session in the history (estimated bytes on the wire, both directions). */
export interface UsageSession {
  id: number;
  startedAt: string;
  month: string;
  seconds: number;
  bytes: number;
  network: Network | null;
}

/** Data used streaming from one console. */
export interface HostUsage {
  hostId: string;
  /** ISO-8601: first session or last reset; empty if never used. */
  since: string;
  /** Current month, local time ("YYYY-MM"). */
  month: string;
  total: UsageTotals;
  thisMonth: UsageTotals;
  /** Latest sessions, newest first. */
  history: UsageSession[];
}

/** Sent with `session.ended` when the session moved data: the browser asks Wi-Fi or mobile. */
export interface EndedUsage {
  hostId: string;
  sessionId: number;
  bytes: number;
  seconds: number;
}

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
  | { type: 'usage.get'; hostId: string }
  | { type: 'usage.reset'; hostId: string }
  | { type: 'usage.tag'; hostId: string; sessionId: number; network: Network }
  | { type: 'session.start'; hostId: string; connection?: ConnectionMode }
  | { type: 'psn.status' }
  | { type: 'psn.login_url' }
  | { type: 'psn.link'; redirectUrl: string }
  | { type: 'psn.unlink' }
  | { type: 'psn.devices' }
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
  | ({ type: 'usage' } & HostUsage)
  | { type: 'session.started'; hostId: string; connection?: 'internet' }
  | { type: 'psn.status'; linked: boolean; accountId?: string }
  | { type: 'psn.linked'; linked: boolean; accountId?: string }
  | { type: 'psn.login_url'; url: string }
  | { type: 'psn.devices'; devices: PsnDevice[] }
  | { type: 'sdp.offer'; sdp: string }
  | { type: 'ice.candidate'; candidate: string; mid: string }
  | { type: 'session.state'; state: SessionState }
  | { type: 'session.pin_request'; incorrect: boolean }
  | { type: 'session.ended'; reason: string; reasonText: string; usage?: EndedUsage }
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
  /** Maximum asked of the console for this session (FS-06 R6). */
  targetKbps?: number;
  latencyMode?: LatencyMode;
  framesLost: number;
  /** Estimated data used by this session so far, both directions. */
  sessionBytes?: number;
  width: number;
  height: number;
  rttMs?: number;
  tsPath: string; // 'direct' | 'derp:<region>' | 'local' | 'unknown'
  /** The path in use (TS-19). */
  connection?: 'lan' | 'tailscale' | 'internet';
  remoteAddress?: string;
}

export type ControlIn =
  | BridgeStats
  | { type: 'rumble'; left: number; right: number; source?: 'rumble' | 'haptics' }
  | { type: 'keyboard.open'; text: string }
  | { type: 'keyboard.text'; text: string }
  | { type: 'keyboard.close' };
