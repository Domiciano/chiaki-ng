// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Latency test on the host (TS-13 §4, CA-04.12): for each priority ("low", "smooth") it
// connects to the PS5 through the real app, reads the overlay for 15 s and measures
// input-to-frame latency: a D-pad key is dispatched in the page (keyboard mode) and the
// time until the next video frame that visibly changes is recorded. That covers
// browser input -> DataChannel -> bridge -> PS5 -> encoder -> bridge -> WebRTC -> decode
// -> frame presented to the compositor (only the display scan-out is missing).
// The PS5 must be registered and ON ITS HOME SCREEN with no game in front: the test presses
// the D-pad, which a game would receive. It wakes the console if needed. Run: npm run latency
import { expect, test, type Page } from '@playwright/test';

const SIGNAL = process.env.BRIDGE_SIGNAL ?? 'ws://127.0.0.1:8090/signal';
const PRESSES = Number(process.env.PRESSES ?? 16);

type Msg = { type: string; id?: string; [k: string]: unknown };

/** One request to the bridge's signaling (TS-03), outside the page. */
async function bridgeRequest(msg: Msg, expectType: string): Promise<Msg> {
  const ws = new WebSocket(SIGNAL);
  const id = `e2e-${Math.random().toString(36).slice(2)}`;
  try {
    return await new Promise<Msg>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${expectType}`)), 10_000);
      ws.onmessage = (ev) => {
        const m = JSON.parse(String(ev.data)) as Msg;
        if (m.type === 'error' && m.id === id) reject(new Error(String(m.message)));
        if (m.type === expectType && (m.id === id || m.id === undefined)) {
          clearTimeout(timer);
          resolve(m);
        }
      };
      ws.onopen = () => ws.send(JSON.stringify({ ...msg, id }));
      ws.onerror = () => reject(new Error('signal socket error'));
    });
  } finally {
    ws.close();
  }
}

async function ps5Id(): Promise<string> {
  const r = await bridgeRequest({ type: 'hosts.list' }, 'hosts.updated');
  const hosts = (r.hosts as Array<{ id: string; registered?: boolean; name?: string }>) ?? [];
  const h = hosts.find((x) => x.registered) ?? hosts[0];
  if (!h) throw new Error('no console known to the bridge');
  return h.id;
}

interface OverlaySample {
  latency: number | null;
  net: number | null;
  jitter: number | null;
  decode: number | null;
  fps: number | null;
  kbps: number | null;
  audioJb: number | null;
  priority: string | null;
}

async function overlaySample(page: Page): Promise<OverlaySample> {
  const t = (await page.locator('.stats-overlay').innerText().catch(() => '')).replace(/ /g, ' ');
  const num = (re: RegExp) => {
    const m = t.match(re);
    return m ? Number(m[1].replace(/\./g, '').replace(',', '.')) : null;
  };
  return {
    latency: num(/Latencia estimada ([\d.,]+) ms/),
    net: num(/red ([\d.,]+)/),
    jitter: num(/jitter buffer ([\d.,]+)/),
    decode: num(/decodif\. ([\d.,]+)/),
    fps: num(/· ([\d.,]+) fps/),
    kbps: num(/Bitrate ([\d.]+) kbps/),
    audioJb: num(/audio ([\d.,]+) ms de buffer/),
    priority: t.match(/Prioridad: ([a-zíá ]+?) ·/)?.[1] ?? null,
  };
}

/** Installs a requestVideoFrameCallback loop that diffs each frame (64x36 grey) with the previous one. */
async function installFrameDiff(page: Page) {
  await page.evaluate(() => {
    const v = document.querySelector('video.stream-video') as HTMLVideoElement & {
      requestVideoFrameCallback: (cb: (now: number, meta: { expectedDisplayTime?: number; receiveTime?: number }) => void) => number;
    };
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 36;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    let prev: Uint8ClampedArray | null = null;
    const w = window as unknown as { __frames: Array<{ t: number; rx: number | null; diff: number }> };
    w.__frames = [];
    const onFrame = (now: number, meta: { expectedDisplayTime?: number; receiveTime?: number }) => {
      ctx.drawImage(v, 0, 0, 64, 36);
      const d = ctx.getImageData(0, 0, 64, 36).data;
      let sum = 0;
      if (prev) for (let i = 0; i < d.length; i += 4) sum += Math.abs(d[i] + d[i + 1] + d[i + 2] - prev[i] - prev[i + 1] - prev[i + 2]) / 3;
      prev = d;
      w.__frames.push({ t: meta.expectedDisplayTime ?? now, rx: meta.receiveTime ?? null, diff: sum / (64 * 36) });
      if (w.__frames.length > 20000) w.__frames.splice(0, 10000);
      v.requestVideoFrameCallback(onFrame);
    };
    v.requestVideoFrameCallback(onFrame);
  });
}

const median = (a: number[]) => {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};
const pct = (a: number[], p: number) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor((s.length * p) / 100))];
};
const avg = (a: Array<number | null>) => {
  const v = a.filter((x): x is number => x !== null && Number.isFinite(x));
  return v.length ? v.reduce((x, y) => x + y, 0) / v.length : NaN;
};

async function measure(page: Page, mode: string) {
  // Overlay for 15 s.
  const samples: OverlaySample[] = [];
  for (let i = 0; i < 15; i++) {
    await page.waitForTimeout(1000);
    samples.push(await overlaySample(page));
  }

  await page.screenshot({ path: `test-results/latency-${mode}-screen.png` });
  await installFrameDiff(page);
  // Idle noise (the PS5 home screen animates a little).
  await page.waitForTimeout(3000);
  const noise = await page.evaluate(() => (window as unknown as { __frames: Array<{ diff: number }> }).__frames.map((f) => f.diff));
  const threshold = Math.max(1.5, pct(noise, 99) * 2.5);

  const lat: number[] = [];
  const rxLat: number[] = [];
  let misses = 0;
  for (let i = 0; i < PRESSES; i++) {
    const code = i % 2 === 0 ? 'Digit4' : 'Digit3'; // D-pad right / left (TS-05)
    const t0 = await page.evaluate((c) => {
      const t = performance.now();
      window.dispatchEvent(new KeyboardEvent('keydown', { code: c, key: c.slice(-1), bubbles: true }));
      setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: c, key: c.slice(-1), bubbles: true })), 80);
      return t;
    }, code);
    await page.waitForTimeout(1400);
    const f = await page.evaluate(
      ({ t0, threshold }) => (window as unknown as { __frames: Array<{ t: number; rx: number | null; diff: number }> }).__frames.find((x) => x.t > t0 && x.diff > threshold) ?? null,
      { t0, threshold },
    );
    if (f === null || f.t - t0 > 1000) misses++;
    else {
      lat.push(f.t - t0);
      if (f.rx !== null) rxLat.push(f.rx - t0);
    }
  }

  const report = {
    mode,
    overlay: {
      latencyMs: +avg(samples.map((s) => s.latency)).toFixed(1),
      networkMs: +avg(samples.map((s) => s.net)).toFixed(1),
      jitterBufferMs: +avg(samples.map((s) => s.jitter)).toFixed(1),
      decodeMs: +avg(samples.map((s) => s.decode)).toFixed(1),
      fps: +avg(samples.map((s) => s.fps)).toFixed(1),
      kbps: Math.round(avg(samples.map((s) => s.kbps))),
      audioJitterBufferMs: +avg(samples.map((s) => s.audioJb)).toFixed(1),
      priority: samples.at(-1)?.priority ?? null,
    },
    inputToFrame: lat.length
      ? { n: lat.length, misses, medianMs: +median(lat).toFixed(1), p90Ms: +pct(lat, 90).toFixed(1), minMs: +Math.min(...lat).toFixed(1), maxMs: +Math.max(...lat).toFixed(1) }
      : { n: 0, misses },
    // until the changed frame's last packet arrived: input path + PS5 + network back
    inputToReceive: rxLat.length ? { medianMs: +median(rxLat).toFixed(1), p90Ms: +pct(rxLat, 90).toFixed(1) } : null,
    noiseThreshold: +threshold.toFixed(2),
  };
  console.log(`LATENCY ${JSON.stringify(report)}`);
  return report;
}

for (const mode of ['low', 'balanced', 'smooth'] as const) {
  test(`latency ${mode}`, async ({ page }) => {
    const hostId = await ps5Id();
    const original = (await bridgeRequest({ type: 'settings.get', hostId }, 'settings')).settings as Record<string, unknown>;
    await bridgeRequest({ type: 'settings.set', hostId, settings: { ...original, latencyMode: mode } }, 'settings');
    // Leave the console's settings as the user had them, whatever happens below.
    const restore = () => bridgeRequest({ type: 'settings.set', hostId, settings: original }, 'settings').catch(() => {});
    try {
      await run(page, mode);
    } finally {
      // Always end the session, or the next run finds the PS5 "already in use".
      const gear = page.getByRole('button', { name: 'Mostrar controles' });
      if (await gear.isVisible().catch(() => false)) await gear.click().catch(() => {});
      const stop = page.getByRole('button', { name: 'Desconectar' });
      if (await stop.isVisible().catch(() => false)) {
        await stop.click().catch(() => {});
        const wifi = page.getByRole('button', { name: 'Wi-Fi' });
        await wifi.waitFor({ timeout: 15_000 }).then(() => wifi.click()).catch(() => {});
        // The PS5 needs a few seconds to free Remote Play ("already in use") before the next run.
        await page.waitForTimeout(15_000);
      }
      await restore();
    }
  });
}

async function run(page: Page, mode: string) {
  await page.addInitScript(() => {
    localStorage.setItem('chiaki-web.prefs.v1', JSON.stringify({ deadzone: 0.08, showStatsOnStart: true, inputMode: 'keyboard', vibration: 'normal' }));
  });
  await page.goto('/');
  const connect = page.getByRole('button', { name: /^(Conectar|Despertar y conectar)$/ }).first();
  await connect.waitFor({ timeout: 30_000 });
  await connect.click();
  await page.waitForURL(/\/stream\//, { timeout: 90_000 });
  await page.waitForFunction(
    () => {
      const v = document.querySelector('video.stream-video') as HTMLVideoElement | null;
      return !!v && v.readyState >= 2 && v.videoWidth > 0;
    },
    undefined,
    { timeout: 90_000 },
  );
  await page.waitForTimeout(4000); // let the first IDR and the jitter buffer settle
  const r = await measure(page, mode);
  expect(r.overlay.fps).toBeGreaterThan(20);
  expect(r.inputToFrame.n, 'no D-pad press changed the image: is the PS5 on its home screen?').toBeGreaterThan(PRESSES / 2);
}
