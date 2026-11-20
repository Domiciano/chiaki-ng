// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { SignalClient, type ConnectionState } from './SignalClient';
import type { Host, MessageOf, ServerMessageType } from '../types/protocol';

const Ctx = createContext<SignalClient | null>(null);

export function SignalProvider({ client, children }: { client: SignalClient; children: ReactNode }) {
  useEffect(() => {
    client.connect();
    return () => client.close();
  }, [client]);
  return <Ctx.Provider value={client}>{children}</Ctx.Provider>;
}

export function useSignal(): SignalClient {
  const c = useContext(Ctx);
  if (!c) throw new Error('useSignal outside SignalProvider');
  return c;
}

export function useConnectionState(): ConnectionState {
  const c = useSignal();
  const [s, setS] = useState(c.state);
  useEffect(() => {
    setS(c.state);
    return c.onState(setS);
  }, [c]);
  return s;
}

export function useSignalEvent<T extends ServerMessageType>(type: T, fn: (m: MessageOf<T>) => void, deps: unknown[] = []) {
  const c = useSignal();
  useEffect(() => c.on(type, fn), [c, type, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Live console list: pushed by the bridge on every change (FS-02). */
export function useHosts(): Host[] | null {
  const c = useSignal();
  const state = useConnectionState();
  const [hosts, setHosts] = useState<Host[] | null>(null);
  useEffect(() => c.on('hosts.updated', (m) => setHosts(m.hosts)), [c]);
  useEffect(() => {
    if (state === 'open') c.send({ type: 'hosts.list' });
  }, [c, state]);
  return hosts;
}
