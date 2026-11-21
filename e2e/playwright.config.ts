// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// End-to-end tests against the real deployment on the host (TS-07, TS-13).
// Uses the installed Google Chrome: Playwright's Chromium has no H.264 decoder.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  timeout: 6 * 60_000,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.STREAM_WEB_URL ?? 'http://127.0.0.1:8080',
    channel: 'chrome',
    headless: false, // a visible window keeps Chrome's video pipeline (decode + compositor) real
    viewport: { width: 1280, height: 720 },
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
  },
});
