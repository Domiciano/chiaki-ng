// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// FS-04 R6, CA-04.14: during a session the toolbar folds into the blue gear after 10 s
// without touching the screen, and the gear opens it again. Needs the PS5 (one session).
// Screenshots go to test-results/. Run: npx playwright test toolbar.spec.ts
import { expect, test } from '@playwright/test';

for (const viewport of [
  { name: 'portrait', width: 390, height: 844 },
  { name: 'landscape', width: 844, height: 390 },
]) {
  test(`toolbar folds into the gear (${viewport.name})`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.addInitScript(() => {
      localStorage.setItem('chiaki-web.prefs.v1', JSON.stringify({ deadzone: 0.08, showStatsOnStart: true, inputMode: 'keyboard', vibration: 'normal' }));
    });
    await page.goto('/');
    const connect = page.getByRole('button', { name: /^(Conectar|Despertar y conectar)$/ }).first();
    await connect.waitFor({ timeout: 30_000 });
    await connect.click();
    await page.waitForURL(/\/stream\//, { timeout: 90_000 });
    await page.waitForFunction(() => {
      const v = document.querySelector('video.stream-video') as HTMLVideoElement | null;
      return !!v && v.readyState >= 2 && v.videoWidth > 0;
    }, undefined, { timeout: 90_000 });

    const toolbar = page.locator('nav.stream-toolbar');
    const gear = page.locator('button.tool-gear');
    await expect(toolbar).not.toHaveClass(/folded/);
    await page.screenshot({ path: `test-results/toolbar-${viewport.name}-1-open.png` });

    await page.waitForTimeout(10_800);
    await expect(toolbar).toHaveClass(/folded/);
    await expect(gear).toHaveClass(/shown/);
    await page.screenshot({ path: `test-results/toolbar-${viewport.name}-2-folded.png` });

    await gear.click();
    await expect(toolbar).not.toHaveClass(/folded/);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `test-results/toolbar-${viewport.name}-3-reopened.png` });
    // the overlay reports the priority read from the offer
    await expect(page.locator('.stats-overlay')).toContainText(/Prioridad: (latencia mínima|equilibrado|fluidez)/);

    await page.getByRole('button', { name: 'Desconectar' }).click(); // opened by the gear above
    const wifi = page.getByRole('button', { name: 'Wi-Fi' });
    await wifi.waitFor({ timeout: 15_000 }).then(() => wifi.click()).catch(() => {});
    await page.waitForTimeout(15_000);
  });
}
