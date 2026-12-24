/**
 * Matched shuffles: "you and another player both dealt a shuffle that
 * starts with the same six cards". These are real.
 *
 * Every player sends the board a sample of their own starts, and every deck
 * dealt here is looked up among everyone else's (game/onlineLeaderboard.ts
 * does the sending and fetching). There are 52·51·50·49·48·47, about 14.7
 * billion, six-card starts, so a match is rare but does happen: a big casino
 * deals over a million decks an hour. Whole decks never match.
 *
 * What the pop-up says is here too (matchWords); ui/ShuffleMatch.ts shows it
 * and ui/MilestoneParty.ts picks a quiet moment for it.
 */
import type { Rank, Suit } from '../core/types';
import { cardIndex, decodeDeck, encodeDeck } from './uniqueShuffle';

export interface MatchedCard { suit: Suit; rank: Rank }

export interface ShuffleMatch {
  /** The other player's name on the online board. */
  name: string;
  /** The cards both shuffles started with, in order. */
  cards: MatchedCard[];
}

/** One player's starts: six letters each (encodeDeck), newest first, run together. */
export interface PlayerStarts {
  id: string;
  name: string;
  starts: string;
}

export const START_CARDS = 6;
/** Starts sent to the board at a time (the function takes no more than this). */
export const STARTS_PER_POST = 1_000;
/** At most one pop-up a day, so it stays a surprise. */
export const MATCH_EVERY_MS = 24 * 3600_000;
/** Never straight after opening the game. */
export const MATCH_SETTLE_MS = 5 * 60_000;

/** Whether enough time has passed. `lastAt` is 0 before the first one. */
export function matchMayShow(now: number, openedAt: number, lastAt: number): boolean {
  if (now - openedAt < MATCH_SETTLE_MS) return false;
  // A last time in the future means the device's clock was wrong: ignore it.
  return lastAt > now || now - lastAt >= MATCH_EVERY_MS;
}

/** A start as one number, much quicker to look up than a string. */
function startCode(cards: ReadonlyArray<MatchedCard>): number {
  let n = 0;
  for (let i = 0; i < START_CARDS; i++) n = n * 52 + cardIndex(cards[i]!);
  return n;
}

/** Everyone else's starts, and whose each one is. */
let others = new Map<number, string>();
/** Starts dealt here that haven't been sent yet. */
let unsent: string[] = [];
/** The newest match that hasn't been shown. */
let waiting: ShuffleMatch | null = null;

export function setOtherStarts(players: ReadonlyArray<PlayerStarts>, myId: string | null): void {
  others = new Map();
  for (const p of players) {
    if (p.id === myId) continue;
    for (let i = 0; i + START_CARDS <= p.starts.length; i += START_CARDS) {
      const cards = decodeDeck(p.starts.slice(i, i + START_CARDS));
      if (cards.length === START_CARDS) others.set(startCode(cards), p.name);
    }
  }
}

/** Called for every deck that is really dealt, so it has to stay cheap. */
export function noteDeal(cards: ReadonlyArray<MatchedCard>): void {
  if (unsent.length < STARTS_PER_POST) unsent.push(encodeDeck(cards.slice(0, START_CARDS)));
  if (others.size === 0) return;
  const name = others.get(startCode(cards));
  if (name !== undefined) {
    waiting = { name, cards: cards.slice(0, START_CARDS).map(({ suit, rank }) => ({ suit, rank })) };
  }
}

/** The starts to send next; forgetStarts() once they have arrived. */
export const unsentStarts = (): string => unsent.join('');
export function forgetStarts(sent: string): void {
  unsent = unsent.slice(sent.length / START_CARDS);
}

/** The match to show now, if there is one. It is handed out once. */
export function takeMatch(): ShuffleMatch | null {
  const match = waiting;
  waiting = null;
  return match;
}

/** What the pop-up says about a match. */
export function matchWords(match: ShuffleMatch): { title: string; tag: string; line: string; odds: string } {
  return {
    title: 'MATCHED SHUFFLE',
    tag: 'THE SAME FIRST 6 CARDS',
    line: `You and ${match.name} both dealt a shuffle that starts like this.`,
    odds: 'For any two shuffles, that\'s 1 in 14.7 billion.',
  };
}

/** A made-up match for the Back Room preview. */
export function sampleMatch(): ShuffleMatch {
  return {
    name: 'Lucky Lou',
    cards: [
      { suit: 'Spades', rank: 'K' }, { suit: 'Hearts', rank: '7' }, { suit: 'Clubs', rank: '10' },
      { suit: 'Diamonds', rank: 'A' }, { suit: 'Spades', rank: '3' }, { suit: 'Hearts', rank: 'Q' },
    ],
  };
}
