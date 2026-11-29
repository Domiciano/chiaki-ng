// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Audio the way chiaki plays it (TS-13): the console's Opus packets arrive on the `audio`
// DataChannel, WebCodecs decodes them and an AudioWorklet plays them from a small queue of our
// own. Like chiaki's SDL queue (gui/src/streamsession.cpp), the queue has a target size and,
// when it grows past three times that, the stale backlog is dropped and playback goes on from the
// newest audio. So the sound never drifts behind the image, whatever the network did. Audio and
// video are not synchronised to each other: each plays as soon as it arrives, as in chiaki.

import type { LatencyMode } from '../types/protocol';

export const AUDIO_DC_VERSION = 1;
export const AUDIO_DC_HEADER = 8;
export const AUDIO_DC_OPT_IN = 1;
const RATE = 48000;

/** Queue target per priority, ms (chiaki's "audio buffer size"; it flushes past 3x). */
export const AUDIO_BUFFER_MS: Readonly<Record<LatencyMode, number>> = { low: 20, balanced: 40, smooth: 80 };

export interface AudioDcFrame {
  seq: number;
  /** samples per channel at 48 kHz */
  ts: number;
  opus: Uint8Array;
}

export function parseAudioDcFrame(buf: ArrayBuffer): AudioDcFrame | null {
  if (buf.byteLength <= AUDIO_DC_HEADER) return null;
  const v = new DataView(buf);
  if (v.getUint8(0) !== AUDIO_DC_VERSION) return null;
  return { seq: v.getUint16(2, true), ts: v.getUint32(4, true), opus: new Uint8Array(buf, AUDIO_DC_HEADER) };
}

/** True when `seq` comes after `last` (16-bit wrap-around). */
export function seqNewer(seq: number, last: number): boolean {
  const d = (seq - last) & 0xffff;
  return d !== 0 && d < 0x8000;
}

export interface AudioPlayerStats {
  /** Audio waiting in the queue, ms (the equivalent of a jitter buffer). */
  queuedMs: number;
  targetMs: number;
  /** Times the queue ran dry (silence) and times the backlog was dropped, since the start. */
  underruns: number;
  drops: number;
  /** The device's own output latency, ms, when the browser reports it. */
  outputLatencyMs: number | null;
}

// The worklet: a ring buffer of stereo float samples with chiaki's rule.
const WORKLET = `
class ChiakiAudioQueue extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.cap = 48000; // 1 s
    this.l = new Float32Array(this.cap);
    this.r = new Float32Array(this.cap);
    this.rd = 0; this.wr = 0; this.fill = 0;
    this.target = options.processorOptions.target;
    this.playing = false; this.underruns = 0; this.drops = 0; this.tick = 0;
    this.port.onmessage = (e) => this.push(e.data.l, e.data.r);
  }
  push(l, r) {
    const n = l.length;
    for (let i = 0; i < n; i++) {
      this.l[this.wr] = l[i]; this.r[this.wr] = r[i];
      this.wr = (this.wr + 1) % this.cap;
    }
    this.fill += n;
    if (this.fill > this.cap) { this.rd = (this.rd + this.fill - this.cap) % this.cap; this.fill = this.cap; }
    if (this.fill > 3 * this.target) {
      const drop = this.fill - this.target;
      this.rd = (this.rd + drop) % this.cap; this.fill -= drop; this.drops++;
    }
  }
  process(inputs, outputs) {
    const out = outputs[0];
    const n = out[0].length;
    if (!this.playing && this.fill >= this.target) this.playing = true;
    if (this.playing && this.fill >= n) {
      for (let i = 0; i < n; i++) {
        out[0][i] = this.l[this.rd];
        if (out[1]) out[1][i] = this.r[this.rd];
        this.rd = (this.rd + 1) % this.cap;
      }
      this.fill -= n;
    } else {
      out[0].fill(0); if (out[1]) out[1].fill(0);
      if (this.playing) { this.playing = false; this.underruns++; }
    }
    if (++this.tick % 94 === 0) this.port.postMessage({ fill: this.fill, underruns: this.underruns, drops: this.drops });
    return true;
  }
}
registerProcessor('chiaki-audio-queue', ChiakiAudioQueue);
`;

type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };

export class DcAudioPlayer {
  private decoder: AudioDecoder;
  private node: AudioWorkletNode;
  private lastSeq: number | null = null;
  private last = { fill: 0, underruns: 0, drops: 0 };

  private constructor(private ctx: AudioContext, node: AudioWorkletNode, private targetMs: number) {
    this.node = node;
    node.port.onmessage = (e) => (this.last = e.data);
    this.decoder = new AudioDecoder({
      output: (data) => this.play(data),
      error: () => {},
    });
    this.decoder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 2 });
  }

  /** null when the browser can't (no WebCodecs Opus or AudioWorklet): use the WebRTC audio track. */
  static async create(mode: LatencyMode): Promise<DcAudioPlayer | null> {
    try {
      if (typeof AudioDecoder === 'undefined' || typeof AudioWorkletNode === 'undefined') return null;
      const sup = await AudioDecoder.isConfigSupported({ codec: 'opus', sampleRate: RATE, numberOfChannels: 2 });
      if (!sup.supported) return null;
      // iPhone: play even with the silent switch on, like a game (Safari 16.4+).
      const nav = navigator as AudioSessionNavigator;
      if (nav.audioSession) nav.audioSession.type = 'playback';
      const ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
      if (ctx.sampleRate !== RATE) {
        void ctx.close();
        return null;
      }
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      const targetMs = AUDIO_BUFFER_MS[mode];
      const node = new AudioWorkletNode(ctx, 'chiaki-audio-queue', {
        numberOfInputs: 0,
        outputChannelCount: [2],
        processorOptions: { target: Math.round((targetMs * RATE) / 1000) },
      });
      node.connect(ctx.destination);
      return new DcAudioPlayer(ctx, node, targetMs);
    } catch {
      return null;
    }
  }

  /** One message from the `audio` DataChannel. Late (reordered) packets are dropped. */
  push(buf: ArrayBuffer) {
    const f = parseAudioDcFrame(buf);
    if (!f || this.decoder.state !== 'configured') return;
    if (this.lastSeq !== null && !seqNewer(f.seq, this.lastSeq)) return;
    this.lastSeq = f.seq;
    this.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round((f.ts * 1e6) / RATE), data: f.opus }));
  }

  private play(data: AudioData) {
    const n = data.numberOfFrames;
    const l = new Float32Array(n);
    const r = new Float32Array(n);
    data.copyTo(l, { planeIndex: 0, format: 'f32-planar' });
    data.copyTo(r, { planeIndex: data.numberOfChannels > 1 ? 1 : 0, format: 'f32-planar' });
    data.close();
    this.node.port.postMessage({ l, r }, [l.buffer, r.buffer]);
  }

  /** Browsers start the context suspended without a user gesture (iOS). */
  get running(): boolean {
    return this.ctx.state === 'running';
  }

  async resume(): Promise<boolean> {
    await this.ctx.resume().catch(() => {});
    return this.running;
  }

  stats(): AudioPlayerStats {
    const ol = (this.ctx as AudioContext & { outputLatency?: number }).outputLatency;
    return {
      queuedMs: (this.last.fill * 1000) / RATE,
      targetMs: this.targetMs,
      underruns: this.last.underruns,
      drops: this.last.drops,
      outputLatencyMs: typeof ol === 'number' && ol > 0 ? ol * 1000 : null,
    };
  }

  close() {
    try {
      this.decoder.close();
    } catch {
      /* already closed */
    }
    this.node.disconnect();
    void this.ctx.close();
  }
}
