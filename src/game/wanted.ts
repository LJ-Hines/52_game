/**
 * The WANTED board — 52 poker hands to find today.
 *
 * It opens once the player has been shown the Challenges and hangs right under
 * them. The hands follow the date, so everyone hunts the same ones, and at
 * local midnight (with the missions) a new board goes up. A hand counts
 * wherever it turns up in a deck, scored or not, new to the Hands book or not.
 * Finding all 52 pays WANTED.reward, once a day. Single hands pay nothing.
 *
 * Any five exact cards are as likely as any other five, so a royal is no
 * harder to find here than a pair: the mix below is only for variety. A full
 * board takes about 250,000 decks looked through.
 *
 * DOM-free: ChallengesPanel draws it, the engine reports finds.
 */
import type { HandType } from '../core/types';
import { dateKeyFor, seededRng } from './dailyHands';
import { handsOfType } from './handCollection';
import { introSeen } from './intros';
import type { GameState } from './state';

export const WANTED = {
  /** Cash for finding the whole board. */
  reward: 5_000_000,
  /** What's on a board, rarest first. */
  mix: [
    ['Royal Flush', 1], ['Straight Flush', 3], ['Four of a Kind', 5], ['Full House', 7], ['Flush', 8],
    ['Straight', 8], ['Three of a Kind', 7], ['Two Pair', 7], ['One Pair', 6],
  ] as const satisfies readonly (readonly [HandType, number])[],
};
/** How many hands are on a board. */
export const WANTED_HANDS = WANTED.mix.reduce((n, [, count]) => n + count, 0);

export interface WantedHand { type: HandType; index: number }

/** The player's board: the day it's for and what they've found of it. */
export interface WantedBoard {
  /** Local date, "2026-12-27". */
  day: string;
  /** Found hands (colex indices, see handCollection.ts). */
  found: number[];
  /** The reward has been paid. */
  paid: boolean;
}

let dealt: { day: string; hands: WantedHand[]; indices: ReadonlySet<number> } | null = null;
function deal(day: string): NonNullable<typeof dealt> {
  if (dealt?.day === day) return dealt;
  const rng = seededRng(`wanted-${day}`);
  const hands: WantedHand[] = [];
  const indices = new Set<number>();
  for (const [type, count] of WANTED.mix) {
    const all = handsOfType(type);
    for (let n = 0; n < count;) {
      const index = all[Math.min(all.length - 1, Math.floor(rng() * all.length))]!;
      if (indices.has(index)) continue;
      indices.add(index);
      hands.push({ type, index });
      n++;
    }
  }
  return (dealt = { day, hands, indices });
}

/** The 52 hands of a day's board. */
export const wantedHands = (day: string): readonly WantedHand[] => deal(day).hands;

/** Put today's board up: the first one once Challenges have been introduced,
 *  then a new one each day. True if it changed. */
export function freshWanted(s: GameState): boolean {
  const day = dateKeyFor();
  if (s.wanted ? s.wanted.day === day : !introSeen(s, 'challenges')) return false;
  s.wanted = { day, found: [], paid: false };
  return true;
}

/** What the engine should look out for, or null with nothing left to find. */
export const wantedIndices = (s: GameState): ReadonlySet<number> | null =>
  s.wanted && !s.wanted.paid ? deal(s.wanted.day).indices : null;

/** Stamp a hand. False if it isn't on the board or was found already. */
export function stampWanted(s: GameState, index: number): boolean {
  const w = s.wanted;
  if (!w || !deal(w.day).indices.has(index) || w.found.includes(index)) return false;
  w.found.push(index);
  return true;
}

/** Dev helper: stamp all but one hand, so the reward can be tried. */
export function leaveOneWanted(s: GameState): void {
  const day = dateKeyFor();
  s.wanted = { day, found: wantedHands(day).slice(0, -1).map((w) => w.index), paid: false };
  s.markChanged();
}

/** Saves from before the board was daily held a list here: those start afresh. */
export function loadWanted(raw: unknown): WantedBoard | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Partial<WantedBoard>;
  if (typeof r.day !== 'string' || !Array.isArray(r.found)) return null;
  // Only today's hands matter; an older board is about to be replaced.
  const today = r.day === dateKeyFor() ? deal(r.day).indices : null;
  return { day: r.day, found: today ? [...new Set(r.found)].filter((i) => today.has(i)) : [], paid: r.paid === true };
}
