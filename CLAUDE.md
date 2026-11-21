# CLAUDE.md

stream-web is a web app to play from the browser: PS5 Remote Play (through `chiaki-web-bridge`, on `chiaki-lib`) and, planned, a Windows PC running Sunshine (through `moonlight-web-bridge`, on `moonlight-common-c`). Video, audio and input go over WebRTC; signaling over a WebSocket (`/signal`).

## Sibling repositories

The app and the bridges are sibling repositories, never nested:

```
Documents/chiaki/
  stream-web/            this repo: frontend/, serve/, specs/, shared/fixtures/, start-windows.ps1
  chiaki-web-bridge/     PS5 bridge (C++, AGPL), builds against ../chiaki-ng
  chiaki-ng/             fork of chiaki-ng (chiaki-lib, desktop client)
  moonlight-web-bridge/  Sunshine bridge (C++, GPLv3), on moonlight-common-c
```

- The app links no bridge code; it only speaks the signaling and WebRTC contracts in `specs/`.
- `shared/fixtures/` holds the binary input contract; the bridge tests read it from `../stream-web/shared/fixtures`.
- Paths like `lib/…` or `gui/…` in the specs refer to `chiaki-ng`.

## Build and test

```bash
npm --prefix frontend ci
npm --prefix frontend test        # vitest
npm --prefix frontend run build   # frontend/dist, served by serve/server.mjs
npm --prefix frontend run dev     # http://localhost:5173 with /signal proxied to the bridge
```

On the Windows host: `powershell -ExecutionPolicy Bypass -File start-windows.ps1` starts the PS5 bridge (from `../chiaki-web-bridge`), `serve/server.mjs` on 127.0.0.1:8080, and expects `tailscale serve` on 443. `-Stop` stops them. Logs: `%LOCALAPPDATA%\chiaki-web\logs`; data (console secrets): `%LOCALAPPDATA%\chiaki-web\data`.

## Specs

`specs/` holds the versioned specs (semver in `VERSION`). Each `specs/vX.Y.Z/` has `functional/` (FS-NN), `technical/` (TS-NN) and a `devprogress.md` to update as tasks progress. Conventions: `specs/README.md`. Specs are in Spanish; code identifiers in English, UI text in Spanish.

## Conventions

- Source files carry an `SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL` header.
- The app must work without any relay of its own (Tailscale direct, or DERP); relays are opt-in per console.
