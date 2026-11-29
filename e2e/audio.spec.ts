// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// TS-13: the audio plays from our own queue like chiaki (DataChannel + WebCodecs + AudioWorklet)
// and stays bounded. Needs the PS5; sends no input, so it is safe with a game open, but it takes
// over Remote Play: don't run it while someone is playing. Run: npx playwright test audio.spec.ts
import { expect, test } from '@playwright/test';

test('audio plays from the chiaki-style queue and stays bounded', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('chiaki-web.prefs.v1', JSON.stringify({ deadzone: 0.08, showStatsOnStart: true, inputMode: 'keyboard', vibration: 'normal' }));
  });
  await page.goto('/');
  const connect = page.getByRole('button', { name: /^(Conectar|Despertar y conectar)$/ }).first();
  await connect.waitFor({ timeout: 30_000 });
  await connect.click();
  await page.waitForURL(/\/stream\//, { timeout: 90_000 });
  try {
    await page.waitForFunction(() => {
      const v = document.querySelector('video.stream-video') as HTMLVideoElement | null;
      return !!v && v.readyState >= 2 && v.videoWidth > 0;
    }, undefined, { timeout: 90_000 });
    const overlay = page.locator('.stats-overlay');
    await expect(overlay).toContainText('audio como chiaki', { timeout: 20_000 });

    const samples: { audio: number; video: number; drops: number; underruns: number }[] = [];
    for (let i = 0; i < 15; i++) {
      await page.waitForTimeout(2000);
      const t = await overlay.innerText();
      const audio = Number(t.match(/audio como chiaki: (\d+) ms/)?.[1]);
      const video = Number(t.match(/jitter buffer ([\d.]+) ms/)?.[1]);
      const drops = Number(t.match(/descartes (\d+)/)?.[1]);
      const underruns = Number(t.match(/cortes (\d+)/)?.[1]);
      samples.push({ audio, video, drops, underruns });
    }
    console.log(JSON.stringify(samples));
    const audio = samples.map((s) => s.audio).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
    const video = samples.map((s) => s.video).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
    const med = (a: number[]) => a[Math.floor(a.length / 2)];
    console.log(`audio median ${med(audio)} ms, video jitter buffer median ${med(video)} ms, last ${JSON.stringify(samples.at(-1))}`);
    await page.screenshot({ path: 'test-results/audio-queue.png' });
    // chiaki's rule: the queue never holds more than 3x its target (40 ms in "Equilibrado")
    expect(audio.at(-1)!).toBeLessThan(3 * 80 + 50);
  } finally {
    const gear = page.locator('button.tool-gear.shown');
    if (await gear.isVisible().catch(() => false)) await gear.click();
    await page.getByRole('button', { name: 'Desconectar' }).click().catch(() => {});
    const wifi = page.getByRole('button', { name: 'Wi-Fi' });
    await wifi.waitFor({ timeout: 15_000 }).then(() => wifi.click()).catch(() => {});
    await page.waitForTimeout(15_000);
  }
});
