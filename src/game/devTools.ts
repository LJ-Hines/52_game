/**
 * The testing buttons (Stats > Back Room) stay out of sight until the code
 * is typed into Stats > Paperwork > Enter code. Kept per device, not in the
 * save, so sharing a save string never carries them along.
 *
 * This only keeps them out of players' way: anyone can read the code here.
 */
import type { GameState } from './state';
import { TRACKED_HANDS, emptyCollection, handsOfType } from './handCollection';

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

/** Fill the Hands book but for a random few, to try the end of a round. */
export function leaveHands(s: GameState, left: number): void {
  // New sets: saving assumes a set it has seen only ever grows.
  const { found } = s.handCollection = emptyCollection();
  for (const type of TRACKED_HANDS) for (const i of handsOfType(type)) found[type].add(i);
  for (let n = 0; n < left;) {
    const type = TRACKED_HANDS[Math.floor(Math.random() * TRACKED_HANDS.length)]!;
    const all = handsOfType(type);
    if (found[type].delete(all[Math.floor(Math.random() * all.length)]!)) n++;
  }
  s.markChanged();
}
