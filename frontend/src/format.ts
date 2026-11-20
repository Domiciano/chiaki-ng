// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Data sizes in decimal units (1 MB = 1.000.000 bytes), as mobile carriers bill them.

export function formatBytes(bytes: number): string {
  const fmt = (v: number, digits: number) => v.toLocaleString('es', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  if (bytes >= 1e9) return `${fmt(bytes / 1e9, 2)} GB`;
  if (bytes >= 1e6) return `${fmt(bytes / 1e6, 1)} MB`;
  return `${fmt(bytes / 1e3, 0)} KB`;
}

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return `${m} min`;
  return `${seconds} s`;
}
