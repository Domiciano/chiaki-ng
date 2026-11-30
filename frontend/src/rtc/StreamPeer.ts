// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Browser side of the WebRTC session (TS-03, TS-04). The bridge offers; we answer.

import type { SignalClient } from '../signal/SignalClient';
import type { ControlIn, ControlOut, LatencyMode } from '../types/protocol';
import { unlockIceInterfaces } from './iceUnlock';
import type { DcAudioPlayer } from './DcAudioPlayer';

export interface ClientStats {
  fps: number | null;
  framesDropped: number | null;
  packetsLost: number | null;
  jitterBufferMs: number | null;
  /** Audio jitter buffer (or our own queue): when it grows well past the video's, sound lags the image. */
  audioJitterBufferMs: number | null;
  /** How the audio is played: our own queue like chiaki (`queue`) or the browser's WebRTC track. */
  audioPath: 'queue' | 'webrtc';
  /** Own queue only: target, silences and dropped backlogs since the start (TS-13). */
  audioTargetMs: number | null;
  audioUnderruns: number | null;
  audioDrops: number | null;
  processingMs: number | null;
  decodeMs: number | null;
  rttMs: number | null;
  bitrateKbps: number | null;
  width: number | null;
  height: number | null;
  decoder: string | null;
  freezes: number | null;
  /** Rough glass-to-glass estimate: half RTT + jitter buffer + decode/processing. */
  latencyMs: number | null;
}

/** The bridge only offers playout-delay with latencyMode "low" (TS-13). */
export function offersZeroPlayoutDelay(sdp: string): boolean {
  return /a=extmap:\d+ http:\/\/www\.webrtc\.org\/experiments\/rtp-hdrext\/playout-delay/.test(sdp);
}

/** The session's priority, from the bridge's offer (`a=x-chiaki-latency-mode`, TS-13). Older
 *  bridges: playout-delay means "low", otherwise "balanced" (what they did without it). */
export function latencyModeFromOffer(sdp: string): LatencyMode {
  const m = sdp.match(/a=x-chiaki-latency-mode:(low|balanced|smooth)/);
  if (m) return m[1] as LatencyMode;
  return offersZeroPlayoutDelay(sdp) ? 'low' : 'balanced';
}

export interface StreamPeerEvents {
  onVideo: (stream: MediaStream) => void;
  onAudio: (stream: MediaStream) => void;
  onControl: (msg: ControlIn) => void;
  onInputOpen: () => void;
  onConnectionState: (s: RTCPeerConnectionState) => void;
  /** The audio switched to our own queue; it may need a user gesture to start (iOS). */
  onAudioPlayer?: (player: DcAudioPlayer) => void;
  /** "Fluidez" margin chosen for this console, ms (default SMOOTH_JITTER_TARGET_MS). */
  smoothMarginMs?: number;
}

/** "Fluidez" margin on top of the browser's adaptive buffer, ms (TS-13 §6). */
export const SMOOTH_JITTER_TARGET_MS = 60;

export function jitterTargetMs(mode: LatencyMode, margin = SMOOTH_JITTER_TARGET_MS): number {
  return mode === 'smooth' ? margin : 0;
}

type ReceiverWithHints = RTCRtpReceiver & { jitterBufferTarget?: number | null; playoutDelayHint?: number };

export class StreamPeer {
  private pc: RTCPeerConnection | null = null;
  private input: RTCDataChannel | null = null;
  private control: RTCDataChannel | null = null;
  private offs: Array<() => void> = [];
  private prev: Record<string, number> | null = null;
  private prevAt = 0;
  /** The session's priority (TS-13), known from the offer. */
  latencyMode: LatencyMode = 'balanced';
  /** Whether this browser let us set the margin (Safari may not). */
  jitterTargetApplied = false;
  /** Own audio queue; unused while the audio stays on the WebRTC track (see ondatachannel). */
  audioPlayer: DcAudioPlayer | null = null;

  constructor(private signal: SignalClient, private ev: StreamPeerEvents) {
    this.offs.push(signal.on('sdp.offer', (m) => void this.onOffer(m.sdp)));
    this.offs.push(
      signal.on('ice.candidate', (m) => {
        if (this.pc && m.candidate) this.pc.addIceCandidate({ candidate: m.candidate, sdpMid: m.mid }).catch(() => {});
      }),
    );
  }

  private async onOffer(sdp: string) {
    this.pc?.close();
    this.latencyMode = latencyModeFromOffer(sdp);
    await unlockIceInterfaces(); // WebKit: expose the Tailscale interface (see iceUnlock.ts)
    // No STUN/TURN: the bridge offers one host candidate on its Tailscale IP (TS-03).
    const pc = new RTCPeerConnection({ iceServers: [] });
    this.pc = pc;
    pc.onicecandidate = (e) => {
      if (e.candidate) this.signal.send({ type: 'ice.candidate', candidate: e.candidate.candidate, mid: e.candidate.sdpMid ?? '' });
    };
    pc.onconnectionstatechange = () => this.ev.onConnectionState(pc.connectionState);
    pc.ontrack = (e) => {
      const r = e.receiver as ReceiverWithHints;
      // "Latencia mínima" and "Equilibrado": no extra margin (TS-03, TS-13). "Fluidez": the same margin on
      // video and audio, so a retransmission and Wi-Fi jitter fit in it and both stay in step (TS-13 §6).
      const ms = jitterTargetMs(this.latencyMode, this.ev.smoothMarginMs);
      if ('jitterBufferTarget' in r) r.jitterBufferTarget = ms;
      if ('playoutDelayHint' in r) r.playoutDelayHint = ms / 1000;
      this.jitterTargetApplied = 'jitterBufferTarget' in r || 'playoutDelayHint' in r;
      const stream = new MediaStream([e.track]);
      if (e.track.kind === 'video') this.ev.onVideo(stream);
      else this.ev.onAudio(stream); // own element: audio is outside the video's sync group
    };
    pc.ondatachannel = (e) => {
      const ch = e.channel;
      if (ch.label === 'input') {
        ch.binaryType = 'arraybuffer';
        this.input = ch;
        ch.onopen = () => this.ev.onInputOpen();
        if (ch.readyState === 'open') this.ev.onInputOpen();
      } else if (ch.label === 'audio') {
        // The own audio queue (DcAudioPlayer) is off: its backlog drops made the sound choppy.
        // Audio stays on the WebRTC track with the browser's own jitter buffer, as before T-38.
      } else if (ch.label === 'control') {
        this.control = ch;
        ch.onmessage = (m) => {
          try {
            this.ev.onControl(JSON.parse(String(m.data)) as ControlIn);
          } catch {
            /* ignore */
          }
        };
      }
    };
    await pc.setRemoteDescription({ type: 'offer', sdp });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    this.signal.send({ type: 'sdp.answer', sdp: answer.sdp ?? '' });
  }

  sendInput(buf: ArrayBuffer) {
    if (this.input?.readyState === 'open') this.input.send(buf);
  }

  sendControl(msg: ControlOut) {
    if (this.control?.readyState === 'open') this.control.send(JSON.stringify(msg));
  }

  /** Per-interval stats (lifetime averages hide trends; see the T-01 spike). */
  async stats(): Promise<ClientStats | null> {
    if (!this.pc) return null;
    const report = await this.pc.getStats();
    let v: Record<string, number | string | undefined> = {};
    let a: Record<string, number | string | undefined> = {};
    let pair: Record<string, number | string | boolean | undefined> = {};
    report.forEach((r: Record<string, unknown> & { type: string }) => {
      if (r.type === 'inbound-rtp' && r.kind === 'video') v = r as typeof v;
      if (r.type === 'inbound-rtp' && r.kind === 'audio') a = r as typeof a;
      if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') pair = r as typeof pair;
    });
    const num = (k: string) => (typeof v[k] === 'number' ? (v[k] as number) : 0);
    const now = performance.now();
    const cur: Record<string, number> = {};
    for (const k of ['jitterBufferDelay', 'jitterBufferEmittedCount', 'totalProcessingDelay', 'totalDecodeTime', 'framesDecoded', 'bytesReceived'])
      cur[k] = num(k);
    for (const k of ['jitterBufferDelay', 'jitterBufferEmittedCount']) cur[`audio.${k}`] = typeof a[k] === 'number' ? (a[k] as number) : 0;
    const d = (k: string) => (cur[k] ?? 0) - (this.prev?.[k] ?? 0);
    const dt = this.prev ? (now - this.prevAt) / 1000 : 0;
    const emitted = d('jitterBufferEmittedCount');
    const decoded = d('framesDecoded');
    const jb = emitted > 0 ? (d('jitterBufferDelay') / emitted) * 1000 : null;
    const aEmitted = d('audio.jitterBufferEmittedCount');
    const ajb = aEmitted > 0 ? (d('audio.jitterBufferDelay') / aEmitted) * 1000 : null;
    const proc = decoded > 0 ? (d('totalProcessingDelay') / decoded) * 1000 : null;
    const dec = decoded > 0 ? (d('totalDecodeTime') / decoded) * 1000 : null;
    const rtt = typeof pair.currentRoundTripTime === 'number' ? pair.currentRoundTripTime * 1000 : null;
    this.prev = cur;
    this.prevAt = now;
    const q = this.audioPlayer?.stats() ?? null;
    return {
      audioPath: q ? 'queue' : 'webrtc',
      audioTargetMs: q?.targetMs ?? null,
      audioUnderruns: q?.underruns ?? null,
      audioDrops: q?.drops ?? null,
      fps: typeof v.framesPerSecond === 'number' ? v.framesPerSecond : null,
      framesDropped: typeof v.framesDropped === 'number' ? v.framesDropped : null,
      packetsLost: typeof v.packetsLost === 'number' ? v.packetsLost : null,
      jitterBufferMs: jb,
      audioJitterBufferMs: q ? q.queuedMs + (q.outputLatencyMs ?? 0) : ajb,
      processingMs: proc,
      decodeMs: dec,
      rttMs: rtt,
      bitrateKbps: dt > 0 ? (d('bytesReceived') * 8) / 1000 / dt : null,
      width: typeof v.frameWidth === 'number' ? v.frameWidth : null,
      height: typeof v.frameHeight === 'number' ? v.frameHeight : null,
      decoder: typeof v.decoderImplementation === 'string' ? v.decoderImplementation : null,
      freezes: typeof v.freezeCount === 'number' ? v.freezeCount : null,
      latencyMs: proc !== null ? (rtt ?? 0) / 2 + proc : null,
    };
  }

  close() {
    this.offs.forEach((o) => o());
    this.offs = [];
    this.input = this.control = null;
    this.audioPlayer?.close();
    this.audioPlayer = null;
    this.pc?.close();
    this.pc = null;
  }
}
