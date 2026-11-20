// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignalClient, SignalError, defaultSignalUrl, type WebSocketLike } from './SignalClient';

class FakeWs implements WebSocketLike {
  static all: FakeWs[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  constructor(public url: string) {
    FakeWs.all.push(this);
  }
  send(d: string) {
    this.sent.push(d);
  }
  close() {
    this.readyState = 3;
    this.onclose?.({});
  }
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  receive(m: object) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
  drop() {
    this.readyState = 3;
    this.onclose?.({});
  }
  last() {
    return JSON.parse(this.sent[this.sent.length - 1]!);
  }
}

const make = () => new SignalClient('ws://x/signal', { factory: (u) => new FakeWs(u), minBackoffMs: 100, maxBackoffMs: 400, requestTimeoutMs: 1000 });

describe('SignalClient', () => {
  beforeEach(() => {
    FakeWs.all = [];
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('builds the same-origin URL', () => {
    expect(defaultSignalUrl({ protocol: 'https:', host: 'domi.tailbd1455.ts.net' })).toBe('wss://domi.tailbd1455.ts.net/signal');
    expect(defaultSignalUrl({ protocol: 'http:', host: 'localhost:5173' })).toBe('ws://localhost:5173/signal');
  });

  it('correlates replies by id and dispatches events', async () => {
    const c = make();
    const states: string[] = [];
    c.onState((s) => states.push(s));
    c.connect();
    const ws = FakeWs.all[0]!;
    ws.open();
    expect(states).toEqual(['connecting', 'open']);

    const seen: string[] = [];
    c.on('hosts.updated', (m) => seen.push(m.hosts[0]!.nickname));
    const p = c.request({ type: 'hosts.list' });
    const req = ws.last();
    expect(req.type).toBe('hosts.list');
    expect(req.id).toBeDefined();
    ws.receive({ type: 'hosts.updated', id: req.id, hosts: [{ id: 'a', nickname: 'PS5-315' }] });
    await expect(p).resolves.toMatchObject({ type: 'hosts.updated' });
    expect(seen).toEqual(['PS5-315']); // replies are also events
  });

  it('rejects on error replies with the bridge code', async () => {
    const c = make();
    c.connect();
    const ws = FakeWs.all[0]!;
    ws.open();
    const p = c.request({ type: 'session.start', hostId: 'x' });
    ws.receive({ type: 'error', id: ws.last().id, code: 'session_active', message: 'Ya hay una sesión activa.' });
    await expect(p).rejects.toMatchObject({ code: 'session_active' });
    await expect(p).rejects.toBeInstanceOf(SignalError);
  });

  it('times out requests', async () => {
    const c = make();
    c.connect();
    FakeWs.all[0]!.open();
    const p = c.request({ type: 'settings.get' });
    vi.advanceTimersByTime(1001);
    await expect(p).rejects.toMatchObject({ code: 'timeout' });
  });

  it('fails pending requests and reconnects with exponential backoff', async () => {
    const c = make();
    c.connect();
    FakeWs.all[0]!.open();
    const p = c.request({ type: 'settings.get' });
    FakeWs.all[0]!.drop();
    await expect(p).rejects.toMatchObject({ code: 'disconnected' });
    expect(c.state).toBe('connecting');

    vi.advanceTimersByTime(99);
    expect(FakeWs.all).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWs.all).toHaveLength(2); // 100 ms
    FakeWs.all[1]!.drop();
    vi.advanceTimersByTime(199);
    expect(FakeWs.all).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeWs.all).toHaveLength(3); // 200 ms
    FakeWs.all[2]!.open(); // success resets the backoff
    FakeWs.all[2]!.drop();
    vi.advanceTimersByTime(100);
    expect(FakeWs.all).toHaveLength(4);
  });

  it('does not send while disconnected and stops reconnecting after close()', () => {
    const c = make();
    expect(c.send({ type: 'hosts.list' })).toBe(false);
    c.connect();
    c.close();
    vi.advanceTimersByTime(10000);
    expect(FakeWs.all).toHaveLength(1);
    expect(c.state).toBe('closed');
  });

  it('records the bridge version from hello', () => {
    const c = make();
    c.connect();
    const ws = FakeWs.all[0]!;
    ws.open();
    ws.receive({ type: 'hello', version: '0.1.0' });
    expect(c.bridgeVersion).toBe('0.1.0');
  });
});
