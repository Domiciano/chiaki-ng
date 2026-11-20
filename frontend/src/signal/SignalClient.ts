// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// WebSocket signaling client (TS-04): exponential reconnect, request/response by id, events.

import type { ClientMessage, MessageOf, ServerMessage, ServerMessageType } from '../types/protocol';

export interface WebSocketLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
}
export type WebSocketFactory = (url: string) => WebSocketLike;

export type ConnectionState = 'connecting' | 'open' | 'closed';

export class SignalError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

type Listener = (msg: ServerMessage) => void;

interface Pending {
  resolve: (m: ServerMessage) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const OPEN = 1;

export interface SignalClientOptions {
  factory?: WebSocketFactory;
  minBackoffMs?: number;
  maxBackoffMs?: number;
  requestTimeoutMs?: number;
}

export function defaultSignalUrl(loc: Pick<Location, 'protocol' | 'host'> = window.location): string {
  return `${loc.protocol === 'https:' ? 'wss:' : 'ws:'}//${loc.host}/signal`;
}

export class SignalClient {
  private ws: WebSocketLike | null = null;
  private listeners = new Map<string, Set<Listener>>();
  private stateListeners = new Set<(s: ConnectionState) => void>();
  private pending = new Map<string, Pending>();
  private nextId = 1;
  private backoff: number;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private factory: WebSocketFactory;
  private opts: Required<Omit<SignalClientOptions, 'factory'>>;
  state: ConnectionState = 'closed';
  bridgeVersion: string | null = null;

  constructor(private url: string, options: SignalClientOptions = {}) {
    this.factory = options.factory ?? ((u) => new WebSocket(u) as unknown as WebSocketLike);
    this.opts = {
      minBackoffMs: options.minBackoffMs ?? 500,
      maxBackoffMs: options.maxBackoffMs ?? 10000,
      requestTimeoutMs: options.requestTimeoutMs ?? 15000,
    };
    this.backoff = this.opts.minBackoffMs;
  }

  connect(): void {
    this.stopped = false;
    this.open();
  }

  close(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.ws?.close();
    this.ws = null;
    this.setState('closed');
  }

  private setState(s: ConnectionState) {
    if (this.state === s) return;
    this.state = s;
    this.stateListeners.forEach((l) => l(s));
  }

  private open() {
    this.setState('connecting');
    const ws = this.factory(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.backoff = this.opts.minBackoffMs;
      this.setState('open');
    };
    ws.onmessage = (ev) => {
      let msg: (ServerMessage & { id?: string }) | null = null;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;
      if (msg.type === 'hello') this.bridgeVersion = msg.version;
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.type === 'error') p.reject(new SignalError(msg.code, msg.message));
        else p.resolve(msg);
      }
      this.emit(msg);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.failPending(new SignalError('disconnected', 'Se perdió la conexión con el puente.'));
      this.setState(this.stopped ? 'closed' : 'connecting');
      if (!this.stopped) this.scheduleReconnect();
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  private scheduleReconnect() {
    const delay = this.backoff;
    this.backoff = Math.min(this.backoff * 2, this.opts.maxBackoffMs);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.stopped) this.open();
    }, delay);
  }

  private failPending(err: Error) {
    this.pending.forEach((p) => {
      clearTimeout(p.timer);
      p.reject(err);
    });
    this.pending.clear();
  }

  private emit(msg: ServerMessage) {
    this.listeners.get(msg.type)?.forEach((l) => l(msg));
    this.listeners.get('*')?.forEach((l) => l(msg));
  }

  /** Fire-and-forget. Returns false if not connected. */
  send(msg: ClientMessage): boolean {
    if (!this.ws || this.ws.readyState !== OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  /** Sends with a correlation id; resolves with the bridge's reply, rejects on `error`. */
  request<T extends ServerMessageType = ServerMessageType>(msg: ClientMessage, timeoutMs?: number): Promise<MessageOf<T>> {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== OPEN) {
        reject(new SignalError('disconnected', 'No hay conexión con el puente.'));
        return;
      }
      const id = String(this.nextId++);
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new SignalError('timeout', 'El puente no respondió a tiempo.'));
      }, timeoutMs ?? this.opts.requestTimeoutMs);
      this.pending.set(id, { resolve: resolve as (m: ServerMessage) => void, reject, timer });
      this.ws.send(JSON.stringify({ ...msg, id }));
    });
  }

  on<T extends ServerMessageType>(type: T | '*', fn: (msg: MessageOf<T>) => void): () => void {
    const set = this.listeners.get(type) ?? new Set<Listener>();
    set.add(fn as Listener);
    this.listeners.set(type, set);
    return () => set.delete(fn as Listener);
  }

  onState(fn: (s: ConnectionState) => void): () => void {
    this.stateListeners.add(fn);
    return () => this.stateListeners.delete(fn);
  }
}
