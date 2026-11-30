// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Stream (FS-04, FS-05): WebRTC video/audio, controller input, overlay and dialogs.

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { describeConnection, LiveStats } from '../components/StatsOverlay';
import { ExitDialog, KeyboardDialog, PinDialog } from '../components/Dialogs';
import { GamepadPoller, type PadInfo } from '../input/GamepadPoller';
import { jitterTargetMs, StreamPeer } from '../rtc/StreamPeer';
import { HitchMeter } from '../rtc/hitchMeter';
import { unlockIceInterfaces } from '../rtc/iceUnlock';
import { useSignal } from '../signal/context';
import { Icon, type IconName } from '../components/Icons';
import { SignalError } from '../signal/SignalClient';
import TouchControls from '../components/TouchControls';
import type { ControllerState } from '../input/inputCodec';
import { INPUT_MODES, loadPrefs, savePrefs, type InputMode } from '../prefs';
import type { BridgeStats, ControlIn, EndedUsage, Network, SessionState } from '../types/protocol';
import { formatBytes, formatDuration } from '../format';

export const WEBRTC_TIMEOUT_MS = 15000; // FS-04 A4
/** Internet mode (FS-17): PSN hole punching before the video. */
export const INTERNET_TIMEOUT_MS = 60000;
/** FS-04 R6: the toolbar folds into the gear after this long without touching the screen. */
export const TOOLBAR_IDLE_MS = 10000;

type Phase = SessionState | 'starting' | 'failed';

/** Toolbar input button: gamepad -> keyboard -> touch -> gamepad (FS-05 R5). */
export const INPUT_MODE_UI: Record<InputMode, { icon: IconName; label: string; next: string }> = {
  gamepad: { icon: 'gamepad', label: 'Mando', next: 'el teclado' },
  keyboard: { icon: 'keyboard', label: 'Teclado', next: 'los controles táctiles' },
  touch: { icon: 'touch', label: 'Táctil', next: 'el mando' },
};

export function nextInputMode(m: InputMode): InputMode {
  return INPUT_MODES[(INPUT_MODES.indexOf(m) + 1) % INPUT_MODES.length]!;
}

/**
 * During a session the page never zooms or scrolls: iOS ignores `user-scalable=no` in the
 * viewport, so pinch (`gesture*`, WebKit) and two-finger moves are cancelled by hand.
 */
function useNoZoom() {
  useEffect(() => {
    const meta = document.querySelector('meta[name="viewport"]');
    const before = meta?.getAttribute('content') ?? null;
    meta?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover');
    const block = (e: Event) => e.preventDefault();
    const multi = (e: TouchEvent) => {
      if (e.touches.length > 1) e.preventDefault();
    };
    const opts = { passive: false } as const;
    document.addEventListener('gesturestart', block, opts);
    document.addEventListener('gesturechange', block, opts);
    document.addEventListener('gestureend', block, opts);
    document.addEventListener('touchmove', multi, opts);
    return () => {
      if (meta && before !== null) meta.setAttribute('content', before);
      document.removeEventListener('gesturestart', block);
      document.removeEventListener('gesturechange', block);
      document.removeEventListener('gestureend', block);
      document.removeEventListener('touchmove', multi);
    };
  }, []);
}

function ToolButton(props: { icon: IconName; label: string; onClick: () => void; active?: boolean; warn?: boolean; className?: string; title?: string }) {
  return (
    <button
      className={`tool-button${props.active ? ' active' : ''}${props.className ? ' ' + props.className : ''}`}
      onClick={props.onClick}
      title={props.title ?? props.label}
      aria-label={props.title ?? props.label}
      aria-pressed={props.active}
    >
      <span className="tool-icon">
        <Icon name={props.icon} />
        {props.warn && <span className="tool-badge" />}
      </span>
      <span className="tool-label">{props.label}</span>
    </button>
  );
}

// Element fullscreen: standard API, or the prefixed one on older iPadOS Safari. iPhone has neither.
type WebkitDocument = Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: () => void };
type WebkitVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

function canElementFullscreen(): boolean {
  const d = document as WebkitDocument;
  return !!(d.fullscreenEnabled || d.webkitFullscreenEnabled);
}

function requestElementFullscreen(el: HTMLElement | null) {
  if (!el) return;
  if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  else (el as WebkitElement).webkitRequestFullscreen?.();
}

function exitElementFullscreen() {
  const d = document as WebkitDocument;
  if (d.exitFullscreen) d.exitFullscreen().catch(() => {});
  else d.webkitExitFullscreen?.();
}

/** Opened from the home screen (manifest display: fullscreen/standalone): already without browser UI. */
function isStandaloneApp(): boolean {
  return (
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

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
  const bridgeEndedRef = useRef(false); // `session.ended` arrived

  const [phase, setPhase] = useState<Phase>('starting');
  const [endText, setEndText] = useState<string | null>(null);
  const [showStats, setShowStats] = useState(() => loadPrefs(localStorage, hostId).showStatsOnStart);
  const [statKeys] = useState(() => loadPrefs(localStorage, hostId).stats);
  // Hidden stats cost nothing per second: the bridge's numbers wait in a ref, and only the relay
  // warning (a boolean) can re-render the view. A re-render and getStats() every second were a
  // candidate for the once-a-second hitch on phones.
  const bridgeRef = useRef<BridgeStats | null>(null);
  const showStatsRef = useRef(showStats);
  showStatsRef.current = showStats;
  const hitchRef = useRef<HitchMeter | null>(null);
  const [relay, setRelay] = useState(false);
  const [pinRequest, setPinRequest] = useState<{ incorrect: boolean } | null>(null);
  const [keyboard, setKeyboard] = useState<string | null>(null);
  const [exitOpen, setExitOpen] = useState(false);
  const [pad, setPad] = useState<PadInfo | null>(null);
  const [inputMode, setInputMode] = useState<InputMode>(() => loadPrefs(localStorage, hostId).inputMode);
  const [needsTap, setNeedsTap] = useState(false); // only when the browser blocks audio autoplay
  const [fsHelpOpen, setFsHelpOpen] = useState(false);
  // End of session: wait for the bridge's `session.ended` (with the data used), then ask
  // "Wi-Fi o datos" so the session lands in the history with its network.
  const [stopping, setStopping] = useState(false);
  const [endUsage, setEndUsage] = useState<EndedUsage | null>(null);
  const [toolsOpen, setToolsOpen] = useState(true);
  const toolsTimer = useRef<number | undefined>(undefined);

  const stop = useCallback(
    (sleep: boolean) => {
      if (endedRef.current) {
        navigate('/');
        return;
      }
      signal.send({ type: 'session.stop', sleep });
      endedRef.current = true;
      setStopping(true);
      setExitOpen(false);
      // If the bridge never confirms (e.g. the WebSocket dropped), do not trap the player here.
      setTimeout(() => {
        if (!bridgeEndedRef.current) navigate('/');
      }, 8000);
    },
    [signal, navigate],
  );

  useNoZoom();
  const onTouchState = useCallback((s: ControllerState) => pollerRef.current?.setTouchState(s), []);

  const toggleInputMode = () => {
    const next = nextInputMode(inputMode);
    setInputMode(next);
    savePrefs({ ...loadPrefs(localStorage, hostId), inputMode: next }, localStorage, hostId);
    pollerRef.current?.setMode(next);
  };

  const answerNetwork = (network: Network) => {
    const u = endUsage;
    setEndUsage(null);
    if (u) void signal.request({ type: 'usage.tag', hostId: u.hostId, sessionId: u.sessionId, network }).catch(() => {});
    navigate('/');
  };

  useEffect(() => {
    endedRef.current = false;
    const onControl = (m: ControlIn) => {
      switch (m.type) {
        case 'stats':
          bridgeRef.current = m;
          setRelay(describeConnection(m).relay);
          break;
        case 'rumble':
          pollerRef.current?.rumble(m.left, m.right, m.source);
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
      smoothMarginMs: loadPrefs(localStorage, hostId).smoothMarginMs,
      onInputOpen: () => {
        if (pollerRef.current) return;
        const poller = new GamepadPoller({
          send: (b) => peer.sendInput(b),
          deadzone: loadPrefs(localStorage, hostId).deadzone,
          onPadChange: setPad,
          mode: loadPrefs(localStorage, hostId).inputMode,
          vibration: loadPrefs(localStorage, hostId).vibration,
          onCombo: (a) => (a === 'toggleStats' ? setShowStats((v) => !v) : setExitOpen(true)),
        });
        pollerRef.current = poller;
        poller.start();
      },
      onAudioPlayer: (player) => {
        if (!player.running) void player.resume().then((ok) => !ok && setNeedsTap(true));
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
        bridgeEndedRef.current = true;
        setStopping(false);
        setEndUsage(m.usage ?? null);
        setPhase('ended');
        setEndText(m.reason === 'stopped' ? null : m.reasonText);
      }),
    ];

    // Ask for the WebKit ICE unlock now, in parallel with the console handshake, so the
    // permission prompt does not eat into the WebRTC timeout once the offer arrives.
    void unlockIceInterfaces();
    // Internet mode: the bridge first asks PSN for the console (a few seconds) before replying.
    signal.request<'session.started'>({ type: 'session.start', hostId }, 40000).then((r) => {
      started = true;
      if (r.connection === 'internet') {
        // Hole punching through PSN takes longer than a LAN or Tailscale start.
        clearTimeout(timeout);
        timeout = setTimeout(onTimeout, INTERNET_TIMEOUT_MS);
      }
    }).catch((e) => {
      endedRef.current = true;
      setPhase('failed');
      setEndText(e instanceof SignalError ? e.message : String(e));
    });

    const onTimeout = () => {
      setPhase((p) => {
        if (p === 'starting' || p === 'connecting') {
          setEndText('No se pudo establecer el video a tiempo. Revisa el modo de conexión de la consola y el firewall del PC.');
          return 'failed';
        }
        return p;
      });
    };
    let timeout = setTimeout(onTimeout, WEBRTC_TIMEOUT_MS);


    return () => {
      clearTimeout(timeout);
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

  // Audio blocked by autoplay: there is no button over the image (the touch controls sit there);
  // the next touch, click or key anywhere, touch controls included, starts it.
  useEffect(() => {
    if (!needsTap) return;
    const resume = () => {
      const player = peerRef.current?.audioPlayer;
      if (player) void player.resume().then((ok) => ok && setNeedsTap(false));
      else audioRef.current?.play().then(() => setNeedsTap(false), () => {});
    };
    const evs = ['pointerup', 'touchend', 'keydown'] as const;
    evs.forEach((t) => window.addEventListener(t, resume, true));
    return () => evs.forEach((t) => window.removeEventListener(t, resume, true));
  }, [needsTap]);

  const fullscreen = () => {
    audioRef.current?.play().catch(() => {});
    if (canElementFullscreen()) {
      if (document.fullscreenElement || (document as WebkitDocument).webkitFullscreenElement) exitElementFullscreen();
      else requestElementFullscreen(rootRef.current);
    } else {
      setFsHelpOpen(true); // iPhone: no element fullscreen, offer the home-screen app or the native player
    }
  };

  const nativeVideoFullscreen = () => {
    setFsHelpOpen(false);
    (videoRef.current as WebkitVideo | null)?.webkitEnterFullscreen?.();
  };

  // Hitch meter (frames painted late), always on: it is one callback per frame, no re-render.
  useEffect(() => {
    if (phase !== 'streaming' || !videoRef.current) return;
    const m = new HitchMeter(videoRef.current, () => ((bridgeRef.current?.fps ?? 60) >= 45 ? 60 : 30));
    if (!m.start()) return;
    hitchRef.current = m;
    return () => {
      m.stop();
      hitchRef.current = null;
    };
  }, [phase]);

  const over = phase === 'ended' || phase === 'failed';

  // FS-04 R6: open the toolbar and fold it again after TOOLBAR_IDLE_MS without activity.
  const openTools = useCallback(() => {
    setToolsOpen(true);
    window.clearTimeout(toolsTimer.current);
    toolsTimer.current = window.setTimeout(() => setToolsOpen(false), TOOLBAR_IDLE_MS);
  }, []);
  useEffect(() => {
    if (phase === 'streaming') openTools();
    else {
      window.clearTimeout(toolsTimer.current);
      setToolsOpen(true);
    }
    return () => window.clearTimeout(toolsTimer.current);
  }, [phase, openTools]);
  // Touching or moving the mouse while it is open restarts the countdown; folded, only the gear opens it.
  const onActivity = (e: ReactPointerEvent) => {
    if (toolsOpen && phase === 'streaming' && (e.type === 'pointerdown' || e.pointerType === 'mouse')) openTools();
  };
  const folded = !toolsOpen && phase === 'streaming';
  const toolsWarn = (relay && !over) || (inputMode === 'gamepad' && !pad);

  return (
    <div className={`stream${inputMode === 'touch' ? ' touch-mode' : ''}`} ref={rootRef} onPointerDown={onActivity} onPointerMove={onActivity}>
      <div className="stream-stage">
        <video ref={videoRef} className="stream-video" autoPlay playsInline muted />
        <audio ref={audioRef} autoPlay />

        {showStats && !over && <LiveStats
            keys={statKeys}
            sample={async () => {
              const peer = peerRef.current;
              return {
                bridge: bridgeRef.current,
                client: (await peer?.stats()) ?? null,
                hitches: hitchRef.current?.stats() ?? null,
                latency: { mode: peer?.latencyMode ?? 'balanced', inputIntervalMs: pollerRef.current?.intervalMs ?? null, marginMs: peer?.jitterTargetApplied ? jitterTargetMs(peer.latencyMode, loadPrefs(localStorage, hostId).smoothMarginMs) : null },
              };
            }}
          />}

        {phase === 'streaming' && inputMode === 'touch' && <TouchControls onState={onTouchState} />}

        {(phase === 'starting' || phase === 'connecting') && <div className="stream-status">Conectando con la consola…</div>}
      </div>

      {/* Below the video in portrait, a column on the left in landscape: never over the image. */}
      <nav className={`stream-toolbar${folded ? ' folded' : ''}`} aria-label="Controles del stream">
        <ToolButton icon="home" label="PS" onClick={() => peerRef.current?.sendControl({ type: 'home' })} />
        <ToolButton
          icon="stats"
          label={relay && !over ? 'Estadísticas (conexión por relé)' : 'Estadísticas'}
          active={showStats}
          warn={relay && !over}
          onClick={() => setShowStats((v) => !v)}
        />
        {!isStandaloneApp() && <ToolButton icon="fullscreen" label="Pantalla completa" onClick={fullscreen} />}
        <ToolButton icon="disconnect" label="Desconectar" onClick={() => stop(false)} />
        <ToolButton
          icon="sleep"
          label="Suspender PS5"
          className="sleep-button"
          onClick={() => {
            if (window.confirm('¿Salir y poner la PS5 en reposo?')) stop(true);
          }}
        />
        <ToolButton
          icon={INPUT_MODE_UI[inputMode].icon}
          label={INPUT_MODE_UI[inputMode].label}
          active={inputMode !== 'keyboard'}
          warn={inputMode === 'gamepad' && !pad}
          title={
            inputMode === 'gamepad'
              ? pad
                ? `Solo mando (${pad.id.slice(0, 40)}${pad.standard ? '' : ', mapeo no estándar'}${pad.canVibrate ? '' : ', este navegador no lo hace vibrar'}). Toca para usar ${INPUT_MODE_UI.gamepad.next}`
                : `Solo mando, pero no se detecta ninguno: pulsa un botón del mando. Toca para usar ${INPUT_MODE_UI.gamepad.next}`
              : inputMode === 'keyboard'
                ? `Solo teclado. Toca para usar ${INPUT_MODE_UI.keyboard.next}`
                : `Controles táctiles en pantalla. Toca para usar ${INPUT_MODE_UI.touch.next}`
          }
          onClick={toggleInputMode}
        />
        <button className={`tool-gear${folded ? ' shown' : ''}`} onClick={openTools} aria-label="Mostrar controles" title="Mostrar controles" tabIndex={folded ? 0 : -1} aria-hidden={!folded}>
          <span className="tool-icon">
            <Icon name="gear" />
            {toolsWarn && <span className="tool-badge" />}
          </span>
        </button>
      </nav>

      {stopping && !over && (
        <div className="modal-backdrop">
          <div className="modal">
            <p>Cerrando la sesión…</p>
          </div>
        </div>
      )}

      {over && endUsage && (
        <div className="modal-backdrop">
          <div className="modal">
            <h3>Sesión terminada</h3>
            {endText && <p className="muted">{endText}</p>}
            <p>
              <b>{formatBytes(endUsage.bytes)}</b> en {formatDuration(endUsage.seconds)}.
            </p>
            <p>¿Esta sesión fue con Wi-Fi o con datos móviles?</p>
            <div className="actions network-choice">
              <button className="primary" onClick={() => answerNetwork('wifi')}>
                Wi-Fi
              </button>
              <button className="primary" onClick={() => answerNetwork('mobile')}>
                Datos móviles
              </button>
            </div>
          </div>
        </div>
      )}

      {over && !endUsage && (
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
      {fsHelpOpen && !over && (
        <div className="modal-backdrop">
          <div className="modal">
            <h3>Pantalla completa en iPhone</h3>
            <p>
              Safari en iPhone no deja poner la página en pantalla completa. Para jugar sin las barras de Safari, abre chiaki
              como app: botón <b>Compartir</b> → <b>Añadir a pantalla de inicio</b>, y entra desde ese icono.
            </p>
            <p className="muted">
              También puedes usar el reproductor de video de iOS: ocupa toda la pantalla, pero oculta los botones de esta
              página (el mando sigue funcionando; sal deslizando hacia abajo).
            </p>
            <div className="actions vertical">
              <button className="primary" onClick={() => setFsHelpOpen(false)}>
                Entendido
              </button>
              <button onClick={nativeVideoFullscreen}>Usar el reproductor de video</button>
            </div>
          </div>
        </div>
      )}
      {exitOpen && !over && <ExitDialog onStop={() => stop(false)} onSleep={() => stop(true)} onCancel={() => setExitOpen(false)} />}
    </div>
  );
}
