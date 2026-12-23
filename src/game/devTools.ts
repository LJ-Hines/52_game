/**
 * The testing buttons (Stats > Back Room) stay out of sight until the code
 * is typed into Stats > Paperwork > Enter code. Kept per device, not in the
 * save, so sharing a save string never carries them along.
 *
 * This only keeps them out of players' way: anyone can read the code here.
 */
const KEY = '52game:dev-tools';
const CODE = 'code';

/** Stands in when storage is blocked: lasts until the page is reloaded. */
let unlocked = false;

export function devToolsOn(): boolean {
  try { return localStorage.getItem(KEY) === '1' || unlocked; } catch { return unlocked; }
}

export function setDevTools(on: boolean): void {
  unlocked = on;
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch { /* storage blocked */ }
}

/** Spaces and capitals don't matter: phone keyboards add both. */
export function isDevCode(typed: string): boolean {
  return typed.trim().toLowerCase() === CODE;
}
