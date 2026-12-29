/**
 * Hands found in decks nobody watched: while the game is closed, and in the
 * real casino during a bonus run. Those decks are never dealt one by one, so
 * the hands in them are worked out:
 *
 *   counts   how many of each hand turned up, on average
 *   book     which hands went in the Hands book. Any five cards in a row of a
 *            shuffled deck are as likely as any other hand, so the book fills
 *            at random, at the pace it would have on screen
 *
 * Both reach achievements and finish rounds. Missions, bounties, the WANTED
 * board and Hand Upgrades are for hands found in play, so they leave these out.
 * DOM-free.
 */
import type { HandType, Suit } from '../core/types';
import { collectionSize } from './dailyHands';
import { HAND_TOTALS, collectionComplete, findAtRandom, skimHands } from './handCollection';
import { ALL_HANDS, WINDOWS_PER_DECK } from './handUpgrades';
import { finishLap } from './laps';
import type { GameState } from './state';

/** Above this many decks on the floor, tables other than the one the
 *  player is looking at shuffle a rotating sample of decks per tick and
 *  their earnings / counters are scaled up to the full table. */
export const FLOOR_SAMPLE_THRESHOLD = 104;
/** Decks per background table that really shuffle each tick when sampling. */
export const FLOOR_SAMPLE_DECKS = 13;

const COUNTED = [
  ['totalPairs', 'One Pair'], ['twoPairsFound', 'Two Pair'], ['threeOfAKindsFound', 'Three of a Kind'], ['straightsFound', 'Straight'],
  ['fullHousesFound', 'Full House'], ['fourOfAKindsFound', 'Four of a Kind'], ['straightFlushesFound', 'Straight Flush'], ['royalFlushesFound', 'Royal Flush'],
] as const satisfies readonly (readonly [string, HandType])[];
const SUITS: readonly Suit[] = ['Spades', 'Hearts', 'Diamonds', 'Clubs'];

/** Count the hands in `decks` more decks. `carry` keeps the parts of a hand left
 *  over; without it they are rounded by chance, so short trips add up too. */
export function countHands(state: GameState, decks: number, carry?: Record<string, number>): void {
  const some = (key: string, type: HandType, share: number): number => {
    const v = (decks * WINDOWS_PER_DECK * HAND_TOTALS[type] * share) / ALL_HANDS + (carry ? carry[key] ?? 0 : Math.random());
    const n = Math.floor(v);
    if (carry) carry[key] = v - n;
    return n;
  };
  const st = state.stats;
  const bases = [state.daily.baseline, state.weekly.baseline];
  for (const [key, type] of COUNTED) {
    const n = some(key, type, 1);
    st[key] += n;
    for (const b of bases) if (key in b) (b as unknown as Record<string, number>)[key]! += n;
    if (key === 'royalFlushesFound') state.bounties.royalsFrom += n;
  }
  for (const x of SUITS) {
    const n = some(`flush_${x}`, 'Flush', 0.25);
    st.flushesBySuit[x] += n;
    for (const b of bases) b.flushesBySuit[x] += n;
  }
}

/** Fives that would have gone in the book out of `decks`, had the player been
 *  there: a big floor only looks at some of its decks (shuffle.ts). */
export function bookDraws(s: GameState, decks: number): number {
  const all = s.totalLines();
  if (!all) return 0;
  const seen = all <= FLOOR_SAMPLE_THRESHOLD ? all : s.tables.reduce((n, t) =>
    n + (t.id === s.activeTableId ? t.lines.length : Math.min(t.lines.length, FLOOR_SAMPLE_DECKS)), 0);
  return decks * (seen / all) * WINDOWS_PER_DECK;
}

/** Up to here fives are drawn one by one; past it the whole book is gone over once. */
const FEW = 400_000;
/**
 * Put `draws` fives in the book, finishing up to `maxRounds` rounds on the way.
 * After those the next book still fills, but its last hand waits for the
 * player. Returns the new hands and the rounds finished.
 */
export function fillBook(state: GameState, draws: number, maxRounds = Infinity): { hands: number; rounds: number } {
  const from = collectionSize(state);
  let n = Math.floor(draws);
  let rounds = 0;
  while (n > 0) {
    const last = rounds < maxRounds;
    n = n > FEW ? skimHands(state.handCollection, n, last) : findAtRandom(state.handCollection, n, last);
    if (!collectionComplete(state.handCollection)) break;
    finishLap(state);
    rounds++;
  }
  const hands = collectionSize(state) - from;
  for (const set of [state.daily, state.weekly]) {
    if (set.baseline.handsFound !== undefined) set.baseline.handsFound += hands;
  }
  return { hands, rounds };
}

/** Rounds a trip away may finish: enough to cash out, never extra ones for more platinum. */
export const awayRounds = (s: GameState): number => Math.max(0, s.roundsNeeded - s.runRounds);
