const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];

/** Human-readable short number: 12,345 → 12.3K. Idle-game style (3 sig figs). */
export function formatShort(n: number): string {
  if (!Number.isFinite(n)) return '∞';
  if (n < 1000) return Math.floor(n).toString();
  const tier = Math.min(SUFFIXES.length - 1, Math.floor(Math.log10(Math.abs(n)) / 3));
  const scaled = n / Math.pow(1000, tier);
  const digits = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
  return scaled.toFixed(digits) + SUFFIXES[tier]!;
}

/** Currency formatter. $ prefix. */
export function formatMoney(n: number): string {
  return '$' + formatShort(n);
}

/** Full comma-separated number (for precision tooltips). */
export function formatFull(n: number): string {
  if (!Number.isFinite(n)) return '∞';
  return Math.floor(n).toLocaleString('en-US');
}

/** 01:23 style. */
export function formatTime(ms: number): string {
  if (ms < 1000) return '<1s';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const secs = s % 60;
  if (m < 60) return `${m}m ${secs}s`;
  const h = Math.floor(m / 60);
  const mins = m % 60;
  return `${h}h ${mins}m`;
}
