#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
//
// Static web server for the Windows host (replaces nginx from TS-06 when the bridge runs
// natively, T-26 option B). TLS is terminated by `tailscale serve` in front of it.
//  - serves frontend/dist with SPA fallback
//  - proxies the /signal WebSocket to the bridge (127.0.0.1:8090)
//  - GET /health: 200 if the bridge accepts connections
//  - redirects any other Host (e.g. http://100.75.89.61) to https://PUBLIC_HOST, because
//    the Gamepad API needs a secure context with a valid certificate (TS-06)
//
//  - optional HTTPS on the home LAN (TS-19, "lan" mode with Tailscale off): https://LAN_IP:8443
//    with a certificate from a local CA the player installs once per device; GET /ca.crt serves
//    that CA (public part only)
//
// Env: WEB_PORT (8080), WEB_BIND (127.0.0.1), WEB_ROOT (../frontend/dist),
//      BRIDGE_SIGNAL_PORT (8090), PUBLIC_HOST (e.g. domi.tailbd1455.ts.net; empty = no redirect),
//      LAN_IP, LAN_TLS_DIR (folder with lan.crt, lan.key, ca.crt), WEB_LAN_PORT (8443)

import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.WEB_PORT || 8080);
const BIND = process.env.WEB_BIND || '127.0.0.1';
const ROOT = path.resolve(process.env.WEB_ROOT || path.join(here, '..', 'frontend', 'dist'));
const BRIDGE_PORT = Number(process.env.BRIDGE_SIGNAL_PORT || 8090);
const PUBLIC_HOST = (process.env.PUBLIC_HOST || '').toLowerCase();
const LAN_IP = process.env.LAN_IP || '';
const LAN_TLS_DIR = process.env.LAN_TLS_DIR || '';
const LAN_PORT = Number(process.env.WEB_LAN_PORT || 8443);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'gamepad=(self), fullscreen=(self)',
};

function log(...a) {
  console.log(new Date().toISOString().slice(11, 19), ...a);
}

/** True if the request should be redirected to the canonical HTTPS name. */
export function needsRedirect(hostHeader, publicHost, lanIp = '') {
  if (!publicHost) return false;
  const host = String(hostHeader || '').toLowerCase().replace(/:\d+$/, '');
  return host !== publicHost && host !== 'localhost' && host !== '127.0.0.1' && !(lanIp && host === lanIp);
}

function bridgeAlive() {
  return new Promise((resolve) => {
    const s = net.connect({ host: '127.0.0.1', port: BRIDGE_PORT });
    const done = (ok) => {
      s.destroy();
      resolve(ok);
    };
    s.setTimeout(1000, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}

function sendFile(res, file, status = 200) {
  const ext = path.extname(file);
  const immutable = file.includes(`${path.sep}assets${path.sep}`);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': TYPES[ext] || 'application/octet-stream',
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  fs.createReadStream(file).pipe(res);
}

async function handle(req, res) {
  const url = new URL(req.url || '/', 'http://x');
  if (needsRedirect(req.headers.host, PUBLIC_HOST, req.socket.encrypted ? LAN_IP : '')) {
    res.writeHead(301, { Location: `https://${PUBLIC_HOST}${url.pathname}${url.search}` });
    return res.end();
  }
  if (url.pathname === '/ca.crt' && LAN_TLS_DIR) {
    // The local CA for the LAN address (TS-19); installing it is the player's choice.
    const ca = path.join(LAN_TLS_DIR, 'ca.crt');
    if (!fs.existsSync(ca)) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/x-x509-ca-cert', 'Content-Disposition': 'attachment; filename="chiaki-web-ca.crt"' });
    return fs.createReadStream(ca).pipe(res);
  }
  if (url.pathname === '/health') {
    const ok = await bridgeAlive();
    res.writeHead(ok ? 200 : 503, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ web: 'ok', bridge: ok ? 'ok' : 'down' }));
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    return res.end();
  }
  const rel = path.normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
  const file = path.join(ROOT, rel);
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
    res.writeHead(400);
    return res.end();
  }
  fs.stat(file, (err, st) => {
    if (!err && st.isFile()) return sendFile(res, file);
    // SPA fallback for client routes (/stream/:id, /settings, ...)
    sendFile(res, path.join(ROOT, 'index.html'));
  });
}

const server = http.createServer(handle);

// WebSocket proxy: pipe the upgraded socket to the bridge, replaying the request head.
function onUpgrade(req, socket, head) {
  const url = new URL(req.url || '/', 'http://x');
  if (url.pathname !== '/signal') return socket.destroy();
  const upstream = net.connect({ host: '127.0.0.1', port: BRIDGE_PORT }, () => {
    let raw = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
    for (let i = 0; i < req.rawHeaders.length; i += 2) raw += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
    upstream.write(raw + '\r\n');
    if (head && head.length) upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  const close = () => {
    socket.destroy();
    upstream.destroy();
  };
  upstream.on('error', (e) => {
    log('bridge connection failed:', e.message);
    close();
  });
  socket.on('error', close);
  socket.setNoDelay(true);
  upstream.setNoDelay(true);
}
server.on('upgrade', onUpgrade);

/** HTTPS on the LAN address, if the certificate exists (TS-19). */
function startLan() {
  if (!LAN_IP || !LAN_TLS_DIR) return;
  const crt = path.join(LAN_TLS_DIR, 'lan.crt');
  const key = path.join(LAN_TLS_DIR, 'lan.key');
  if (!fs.existsSync(crt) || !fs.existsSync(key)) {
    log(`LAN HTTPS off: no certificate in ${LAN_TLS_DIR} (scripts/make-lan-cert.ps1)`);
    return;
  }
  const lan = https.createServer({ cert: fs.readFileSync(crt), key: fs.readFileSync(key) }, handle);
  lan.on('upgrade', onUpgrade);
  lan.on('error', (e) => log('LAN HTTPS failed:', e.message));
  lan.listen(LAN_PORT, LAN_IP, () => log(`chiaki web on https://${LAN_IP}:${LAN_PORT} (LAN)`));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
    console.error(`No build at ${ROOT}. Run: npm --prefix frontend run build`);
    process.exit(1);
  }
  server.listen(PORT, BIND, () => log(`chiaki web on http://${BIND}:${PORT} (root ${ROOT}, bridge :${BRIDGE_PORT}, public ${PUBLIC_HOST || '-'})`));
  startLan();
}
