// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// WebKit (Safari, and every browser on iOS) only gathers ICE candidates on the default-route
// interface, hidden behind an mDNS name, until the page has been granted capture access.
// The Tailscale tunnel is never the default route, so the bridge's only candidate (its
// Tailscale IP) is unreachable. Granting microphone access once lifts that filter for the
// document: WebKit then gathers on every interface, the Tailscale one included, with real IPs.
// The track is stopped immediately; nothing is recorded.

let unlock: Promise<void> | null = null;

export function needsIceUnlock(): boolean {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
  const safari = ua.includes('AppleWebKit') && !/Chrome|Chromium|Edg\//.test(ua);
  return ios || safari;
}

/** Idempotent; resolves even if the user denies access (the stream then only works on the LAN). */
export function unlockIceInterfaces(): Promise<void> {
  if (!needsIceUnlock() || !navigator.mediaDevices?.getUserMedia) return Promise.resolve();
  unlock ??= navigator.mediaDevices
    .getUserMedia({ audio: true })
    .then((s) => s.getTracks().forEach((t) => t.stop()))
    .catch(() => {});
  return unlock;
}
