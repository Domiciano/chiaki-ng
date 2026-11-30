// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Hitch meter: counts the moments the image froze, from the frames the browser actually painted
// (requestVideoFrameCallback). A hitch is a gap between painted frames of 3+ frame times at the
// stream's rate, i.e. 2+ frames that never showed up in time. Pure counting is in countHitches
// so it can be tested; the meter keeps the last minute.

/** Gaps between painted frames (ms) that count as hitches, for a stream at `fps`. */
export function isHitch(gapMs: number, fps: number): boolean {
  return gapMs >= (3 * 1000) / fps - 4;
}

export interface HitchStats {
  /** Hitches in the last 60 s. */
  perMinute: number;
  /** Longest freeze in the last 60 s, ms. */
  worstMs: number;
}

type VideoWithRvfc = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta: { presentedFrames?: number }) => void) => number;
  cancelVideoFrameCallback?: (h: number) => void;
};

export class HitchMeter {
  private events: { at: number; gap: number }[] = [];
  private last = 0;
  private handle = 0;
  private stopped = false;

  constructor(
    private video: HTMLVideoElement,
    private fps: () => number,
  ) {}

  /** False if this browser cannot tell when frames are painted. */
  start(): boolean {
    const v = this.video as VideoWithRvfc;
    if (!v.requestVideoFrameCallback) return false;
    const tick = (now: number) => {
      if (this.stopped) return;
      // A hidden tab or a paused video is not a hitch.
      if (this.last && document.visibilityState === 'visible' && !v.paused && isHitch(now - this.last, this.fps())) this.events.push({ at: now, gap: now - this.last });
      this.last = now;
      this.handle = v.requestVideoFrameCallback!(tick);
    };
    this.handle = v.requestVideoFrameCallback(tick);
    return true;
  }

  stop() {
    this.stopped = true;
    (this.video as VideoWithRvfc).cancelVideoFrameCallback?.(this.handle);
  }

  stats(now = performance.now()): HitchStats {
    this.events = this.events.filter((e) => now - e.at < 60000);
    return { perMinute: this.events.length, worstMs: this.events.reduce((m, e) => Math.max(m, e.gap), 0) };
  }
}
