/**
 * Player profile — display name + stable client id used for leaderboard
 * attribution and save-string portability.
 *
 * No backend yet; everything lives in localStorage. The save-string is
 * already produced by `SaveSystem.exportSave()` — this module adds the
 * profile fields baked into the same save so they round-trip with it.
 */

export interface PlayerProfile {
  /** Stable identity across devices once a save string is imported. */
  clientId: string;
  /** Friendly display name shown in leaderboards & header tooltip. */
  displayName: string;
  /** Unix ms when the profile was first created on this device. */
  createdAt: number;
}

/** RFC4122-ish v4. Good enough for a non-cryptographic id. */
function uuidv4(): string {
  const r = (typeof crypto !== 'undefined' && crypto.getRandomValues)
    ? crypto.getRandomValues(new Uint8Array(16))
    : Uint8Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  r[6] = (r[6]! & 0x0f) | 0x40;
  r[8] = (r[8]! & 0x3f) | 0x80;
  const hex = Array.from(r, (b) => b.toString(16).padStart(2, '0')).join('');
  return (
    hex.slice(0, 8) + '-' +
    hex.slice(8, 12) + '-' +
    hex.slice(12, 16) + '-' +
    hex.slice(16, 20) + '-' +
    hex.slice(20, 32)
  );
}

/** Generates a friendly random name like "Shuffler-7K2A". */
export function makeDefaultName(seed = ''): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const src = seed || Math.random().toString(36);
  let out = '';
  for (let i = 0; i < 4; i++) {
    const ch = src.charCodeAt(i % src.length) ?? 0;
    out += alphabet[(ch * 31 + i * 7) % alphabet.length];
  }
  return `Shuffler-${out}`;
}

/** Still on the name the game gave them? */
export function hasDefaultName(p: PlayerProfile): boolean {
  return /^Shuffler-[A-Z2-9]{4}$/.test(p.displayName);
}

export function newProfile(): PlayerProfile {
  const clientId = uuidv4();
  return {
    clientId,
    displayName: makeDefaultName(clientId),
    createdAt: Date.now(),
  };
}

/** Sanitize a user-entered display name for safety / fit. */
export function sanitizeName(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return makeDefaultName();
  // 2-20 chars, allow letters/digits/space/dash/underscore/dot
  return trimmed.slice(0, 20).replace(/[^A-Za-z0-9 _.\-]/g, '');
}
