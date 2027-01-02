/**
 * Achievements wait while the player is away (January 2027), until the Be Back
 * Soon achievement is earned by collecting enough cash made while away.
 *
 * Until then, whatever a trip away adds to the totals (shuffles, uniques, cash,
 * hands found, decks bought) is also noted in `state.away.held`, and the
 * achievements count the totals without it (achievementInputs). So nothing
 * finishes on the spot when the player is back: it takes playing. Be Back Soon
 * lets everything held count at once, and time away from then on.
 *
 * The real casino behind a bonus run isn't "away": the player is playing.
 */
import { rawInputs } from './achievements';
import type { GameState } from './state';

export interface AwayHold {
  /** Cash collected from trips away, ever. */
  cash: number;
  /** What those trips added to the totals, by total. */
  held: Record<string, number>;
}
export const emptyAway = (): AwayHold => ({ cash: 0, held: {} });

export function loadAway(raw: unknown): AwayHold {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<AwayHold>;
  const num = (v: unknown): number => Math.max(0, Number(v) || 0);
  const held = r.held && typeof r.held === 'object' ? r.held : {};
  return { cash: num(r.cash), held: Object.fromEntries(Object.entries(held).map(([k, v]) => [k, num(v)])) };
}

const hold = (s: GameState, key: string, amount: number): void => {
  if (amount > 0) s.away.held[key] = (s.away.held[key] ?? 0) + amount;
};

/** A trip away begins: nothing is claimed until the returned function is
 *  called with the cash it brought in. */
export function startTrip(s: GameState): (cash: number) => void {
  const before = rawInputs(s);
  before.flushesBySuit = { ...before.flushesBySuit }; // (The live counts otherwise.)
  s.achievementsWait = true;
  return (cash) => {
    const now = rawInputs(s);
    for (const [key, v] of Object.entries(now)) {
      if (typeof v === 'number') hold(s, key, v - ((before as unknown as Record<string, number>)[key] ?? 0));
    }
    for (const suit of Object.keys(now.flushesBySuit) as (keyof typeof now.flushesBySuit)[]) {
      hold(s, `flush_${suit}`, now.flushesBySuit[suit] - before.flushesBySuit[suit]);
    }
    s.away.cash += cash;
    s.achievementsWait = false;
  };
}

/** A trip's take, doubled in the Welcome Back window. */
export function holdCash(s: GameState, amount: number): void {
  s.away.cash += amount;
  hold(s, 'lifetimeMoney', amount);
}

/** A cash-out: these two totals start again, and so does what's held of them. */
export function forgetRunHolds(s: GameState): void {
  delete s.away.held.totalLinesBought;
  delete s.away.held.casinosOwned;
}
