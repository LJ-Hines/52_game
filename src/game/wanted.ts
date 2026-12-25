/**
 * The WANTED board — the last hands of a book.
 *
 * Chance finds most of a book fast and the last few very slowly: over half of
 * the dealing comes after 99.9%. So once WANTED.hands or fewer are left they
 * all go up on a board in the Hands tab. Each one found pays a small bonus and
 * the very last a bigger one, in minutes of what the casino makes.
 *
 * The posters stay up, stamped, until the book is finished or cleared.
 * DOM-free: the Hands tab, the goal card and the news read this state.
 */
import type { HandType } from '../core/types';
import { HAND_TOTALS, TRACKED_HANDS, collectionTotals, emptyCollection, handsOfType } from './handCollection';
import { payPerMinute } from './offers';
import type { GameState } from './state';

export const WANTED = {
  /** The board goes up with this many hands left: one deck's worth. */
  hands: 52,
  /** What a wanted hand pays, in minutes of the casino's pay… */
  minutes: 0.25,
  /** …and the last one of the book. */
  lastMinutes: 3,
  /** The least a wanted hand pays. */
  minPay: 1_000,
};

export interface WantedHand { type: HandType; index: number }

export function handsLeft(s: GameState): number {
  const { discovered, total } = collectionTotals(s.handCollection);
  return total - discovered;
}
export const wantedFound = (s: GameState, w: WantedHand): boolean => s.handCollection.found[w.type]?.has(w.index) ?? false;

/** Put the board up if the book is close enough to done. True if it went up. */
export function openWanted(s: GameState): boolean {
  if (s.wanted) return false;
  const left = handsLeft(s);
  if (left <= 0 || left > WANTED.hands) return false;
  const out: WantedHand[] = [];
  // Rarest first, the order the Hands tab uses.
  for (const type of [...TRACKED_HANDS].sort((a, b) => HAND_TOTALS[a] - HAND_TOTALS[b])) {
    const found = s.handCollection.found[type];
    if (found.size >= HAND_TOTALS[type]) continue;
    for (const index of handsOfType(type)) if (!found.has(index)) out.push({ type, index });
  }
  s.wanted = out;
  s.markChanged();
  return true;
}

/** What finding a wanted hand pays, with `left` still to find after it. */
export function wantedPay(s: GameState, left: number): number {
  return Math.round(Math.max(WANTED.minPay, payPerMinute(s) * (left > 0 ? WANTED.minutes : WANTED.lastMinutes)));
}

/** Dev helper: fill the book but for a random few, so the board goes up. */
export function leaveWanted(s: GameState): void {
  // New sets: saving assumes a set it has seen only ever grows.
  const { found } = s.handCollection = emptyCollection();
  for (const type of TRACKED_HANDS) for (const i of handsOfType(type)) found[type].add(i);
  for (let n = 0; n < WANTED.hands;) {
    const type = TRACKED_HANDS[Math.floor(Math.random() * TRACKED_HANDS.length)]!;
    const all = handsOfType(type);
    if (found[type].delete(all[Math.floor(Math.random() * all.length)]!)) n++;
  }
  s.wanted = null;
  openWanted(s);
}

export function loadWanted(raw: unknown): WantedHand[] | null {
  if (!Array.isArray(raw)) return null;
  const out = raw.filter((w): w is WantedHand => !!w && TRACKED_HANDS.includes(w.type) && Number.isInteger(w.index));
  return out.length ? out.slice(0, WANTED.hands) : null;
}
