// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const version = readFileSync(new URL('../VERSION', import.meta.url), 'utf8').trim();

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  server: {
    // Dev: same-origin /signal proxied to the bridge, like nginx / tailscale serve in production.
    proxy: { '/signal': { target: 'ws://127.0.0.1:8090', ws: true } },
  },
  test: {
    environment: 'node',
  },
});
