// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Stream (FS-04, FS-05): WebRTC video/audio, controller input, overlay and dialogs.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import StatsOverlay, { describePath } from '../components/StatsOverlay';
import { ExitDialog, KeyboardDialog, PinDialog } from '../components/Dialogs';
import { GamepadPoller, type PadInfo } from '../input/GamepadPoller';
import { StreamPeer, type ClientStats } from '../rtc/StreamPeer';
import { useSignal } from '../signal/context';
import { SignalError } from '../signal/SignalClient';
import { loadPrefs } from '../prefs';
import type { BridgeStats, ControlIn, SessionState } from '../types/protocol';

export const WEBRTC_TIMEOUT_MS = 15000; // FS-04 A4

type Phase = SessionState | 'starting' | 'failed';

export default function StreamView() {
  const { hostId = '' } = useParams();
  const signal = useSignal();
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const peerRef = useRef<StreamPeer | null>(null);
  const pollerRef = useRef<GamepadPoller | null>(null);
  const endedRef = useRef(false);

  const [phase, setPhase] = useState<Phase>('starting');
  const [endText, setEndText] = useState<string | null>(null);
  const [showStats, setShowStats] = useState(() => loadPrefs().showStatsOnStart);
  const [bridgeStats, setBridgeStats] = useState<BridgeStats | null>(null);
  const [clientStats, setClientStats] = useState<ClientStats | null>(null);
  const [pinRequest, setPinRequest] = useState<{ incorrect: boolean } | null>(null);
  const [keyboard, setKeyboard] = useState<string | null>(null);
  const [exitOpen, setExitOpen] = useState(false);
  const [pad, setPad] = useState<PadInfo | null>(null);
  const [needsTap, setNeedsTap] = useState(false); // only when the browser blocks audio autoplay

  const stop = useCallback(
    (sleep: boolean) => {
      if (!endedRef.current) signal.send({ type: 'session.stop', sleep });
      endedRef.current = true;
      navigate('/');
    },
    [signal, navigate],
  );

  useEffect(() => {
    endedRef.current = false;
    const onControl = (m: ControlIn) => {
      switch (m.type) {
        case 'stats':
          setBridgeStats(m);
          break;
        case 'rumble':
          pollerRef.current?.rumble(m.left, m.right);
          break;
        case 'keyboard.open':
        case 'keyboard.text':
          setKeyboard(m.text);
          break;
        case 'keyboard.close':
          setKeyboard(null);
          break;
      }
    };
    const peer = new StreamPeer(signal, {
      onVideo: (s) => {
        if (videoRef.current) videoRef.current.srcObject = s;
      },
      onAudio: (s) => {
        if (audioRef.current) {
          audioRef.current.srcObject = s;
          audioRef.current.play().catch(() => setNeedsTap(true));
        }
      },
      onControl,
      onInputOpen: () => {
        if (pollerRef.current) return;
        const poller = new GamepadPoller({
          send: (b) => peer.sendInput(b),
          deadzone: loadPrefs().deadzone,
          onPadChange: setPad,
          onCombo: (a) => (a === 'toggleStats' ? setShowStats((v) => !v) : setExitOpen(true)),
        });
        pollerRef.current = poller;
        poller.start();
      },
      onConnectionState: (s) => {
        if (s === 'failed') {
          setPhase('failed');
          setEndText('No se pudo establecer el video. Revisa BRIDGE_ANNOUNCE_IP, el firewall del rango UDP y que el túnel de Tailscale esté activo.');
        }
      },
    });
    peerRef.current = peer;

    // An `ended` for a previous session (e.g. React StrictMode's remount in dev) can arrive
    // before our own `session.started`: only accept the end of the session we started.
    let started = false;
    const offs = [
      signal.on('session.state', (m) => {
        if (m.state !== 'ended' || started) setPhase(m.state);
      }),
      signal.on('session.pin_request', (m) => setPinRequest({ incorrect: m.incorrect })),
      signal.on('session.ended', (m) => {
        if (!started) return;
        endedRef.current = true;
        setPhase('ended');
        setEndText(m.reasonText);
      }),
    ];

    signal.request({ type: 'session.start', hostId }).then(() => {
      started = true;
    }).catch((e) => {
      endedRef.current = true;
      setPhase('failed');
      setEndText(e instanceof SignalError ? e.message : String(e));
    });

    const timeout = setTimeout(() => {
      setPhase((p) => {
        if (p === 'starting' || p === 'connecting') {
          setEndText('No se pudo establecer el video en 15 s. Revisa BRIDGE_ANNOUNCE_IP y el rango UDP del firewall.');
          return 'failed';
        }
        return p;
      });
    }, WEBRTC_TIMEOUT_MS);

    const statsTimer = setInterval(() => {
      void peer.stats().then((s) => s && setClientStats(s));
    }, 1000);

    return () => {
      clearTimeout(timeout);
      clearInterval(statsTimer);
      offs.forEach((o) => o());
      pollerRef.current?.stop();
      pollerRef.current = null;
      if (!endedRef.current) signal.send({ type: 'session.stop', sleep: false });
      endedRef.current = true;
      peer.close();
      peerRef.current = null;
    };
  }, [signal, hostId]);

  // F2 toggles the overlay (FS-04 R3).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        setShowStats((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const play = () => {
    setNeedsTap(false);
    audioRef.current?.play().catch(() => {});
    rootRef.current?.requestFullscreen?.().catch(() => {});
  };

  const path = describePath(bridgeStats?.tsPath);
  const over = phase === 'ended' || phase === 'failed';

  return (
    <div className="stream" ref={rootRef}>
      <video ref={videoRef} className="stream-video" autoPlay playsInline muted />
      <audio ref={audioRef} autoPlay />

      {showStats && !over && <StatsOverlay bridge={bridgeStats} client={clientStats} />}
      {path.relay && !over && <div className="relay-warning">Conexión por relé: más latencia. Revisa la ruta directa de Tailscale.</div>}

      <div className="stream-toolbar">
        <button onClick={() => peerRef.current?.sendControl({ type: 'home' })} title="Botón PS">
          PS
        </button>
        <button onClick={() => setShowStats((v) => !v)}>Estadísticas</button>
        <button onClick={play}>Pantalla completa</button>
        <button onClick={() => setExitOpen(true)}>Salir</button>
        <span className="muted">{pad ? `Mando: ${pad.id.slice(0, 32)}${pad.standard ? '' : ' (mapeo no estándar)'}` : 'Sin mando: usa el teclado o pulsa un botón del mando'}</span>
      </div>

      {(phase === 'starting' || phase === 'connecting') && <div className="stream-status">Conectando con la consola…</div>}
      {phase === 'streaming' && needsTap && (
        <button className="tap-to-play" onClick={play}>
          Jugar
        </button>
      )}

      {over && (
        <div className="modal-backdrop">
          <div className="modal">
            <h3>{phase === 'failed' ? 'No se pudo iniciar' : 'Sesión terminada'}</h3>
            {endText && <p>{endText}</p>}
            <div className="actions">
              <button className="primary" onClick={() => navigate('/')}>
                Volver a Consolas
              </button>
            </div>
          </div>
        </div>
      )}

      {pinRequest && !over && (
        <PinDialog
          incorrect={pinRequest.incorrect}
          onSubmit={(pin) => {
            signal.send({ type: 'session.pin', pin });
            setPinRequest(null);
          }}
          onCancel={() => stop(false)}
        />
      )}
      {keyboard !== null && !over && (
        <KeyboardDialog
          text={keyboard}
          onChange={(t) => {
            setKeyboard(t);
            peerRef.current?.sendControl({ type: 'keyboard.set_text', text: t });
          }}
          onAccept={() => {
            peerRef.current?.sendControl({ type: 'keyboard.accept' });
            setKeyboard(null);
          }}
          onReject={() => {
            peerRef.current?.sendControl({ type: 'keyboard.reject' });
            setKeyboard(null);
          }}
        />
      )}
      {exitOpen && !over && <ExitDialog onStop={() => stop(false)} onSleep={() => stop(true)} onCancel={() => setExitOpen(false)} />}
    </div>
  );
}
