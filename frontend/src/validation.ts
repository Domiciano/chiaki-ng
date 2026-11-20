// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Form validation shared by the views (FS-02, FS-03, FS-06).

export function isIPv4(s: string): boolean {
  const parts = s.trim().split('.');
  return parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}

export function isValidPin(s: string): boolean {
  return /^\d{8}$/.test(s.trim());
}

/** FS-03 A3: the PSN account id must be base64 of exactly 8 bytes. */
export function isValidPsnAccountId(s: string): boolean {
  const t = s.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(t) || t.length % 4 !== 0) return false;
  try {
    return atob(t).length === 8;
  } catch {
    return false;
  }
}

/** CA-06.3: manual bitrate must be 2000..50000 kbps. */
export function validateBitrate(manual: boolean, kbps: number): string | null {
  if (!manual) return null;
  if (!Number.isInteger(kbps) || kbps < 2000 || kbps > 50000) return 'El bitrate manual debe estar entre 2.000 y 50.000 kbps.';
  return null;
}
