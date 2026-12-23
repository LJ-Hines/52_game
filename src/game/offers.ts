/**
 * Offers: what the paying visitors sell, and what's running because of it.
 *
 *   The Shuffler    two wheels: how much more manual shuffles pay × how long
 *   The Card Shark  find the queen; each round is faster and pays more
 *   Fortune Teller  turn a card: the hand it names pays several times more
 *   The Investor    takes cash away, and brings back more or less of it later
 *
 * Every price and prize is in the four tables below. How they were set
 * (scripts/sim-economy.ts, 4+ tables): a player who spends as they go holds
 * about 150 to 850 shuffles' worth of cash, so a 20% fee costs 30 to 170
 * shuffles' pay. Tapping 3 times a second with a full ×2 chain earns 6
 * shuffles' pay a second, so an average Shuffler spin brings in about 310.
 * A fortune adds about half again to everything for its two minutes: some 90
 * shuffles' pay on Auto-Shuffle alone, 460 when tapping as well.
 *
 * DOM-free. main.ts ticks it, the visitors' windows (ui/VisitorModals.ts)
 * start things, and ui/OfferChip.ts shows what's running.
 */
import type { HandType } from '../core/types';
import type { GameState } from './state';
import { payWager } from './visitors';

export const SHUFFLER = {
  /** Fee as a share of current cash. */
  feeFraction: 0.2,
  /** First wheel: extra pay on manual shuffles (0.25 = +25%). Even odds. */
  bonuses: [0.25, 0.5, 1, 2] as const,
  /** Second wheel: how long it lasts. Even odds. */
  lengthsMs: [10_000, 30_000, 60_000, 120_000] as const,
};

export const SHARK = {
  feeFraction: 0.2,
  /** Find the queen to win stake × payout, then stop or try the next round. */
  rounds: [
    { payout: 1.5, swaps: 6, swapMs: 420 },
    { payout: 2.5, swaps: 9, swapMs: 270 },
    { payout: 5, swaps: 13, swapMs: 180 },
  ] as const,
};

export const FORTUNE = {
  feeFraction: 0.15,
  lengthMs: 120_000,
  /** Three of these are dealt face down. The rarer the hand earns, the more
   *  it's multiplied, so every card is worth about the same. */
  cards: [
    { name: 'THE TWINS', hand: 'One Pair', plural: 'pairs', mult: 2.5 },
    { name: 'THE LOVERS', hand: 'Two Pair', plural: 'two pairs', mult: 4 },
    { name: 'THE TRIO', hand: 'Three of a Kind', plural: 'threes of a kind', mult: 6 },
    { name: 'THE LADDER', hand: 'Straight', plural: 'straights', mult: 7 },
    { name: 'THE RIVER', hand: 'Flush', plural: 'flushes', mult: 5 },
    { name: 'THE MANSION', hand: 'Full House', plural: 'full houses', mult: 6 },
  ] as const satisfies readonly { name: string; hand: HandType; plural: string; mult: number }[],
};
export type FortuneCard = (typeof FORTUNE.cards)[number];

export const INVESTOR = {
  /** Stake choices as a share of current cash. */
  stakeFractions: [0.1, 0.25, 0.5] as const,
  /** How long the money is away (real time, also while the game is closed). */
  awayMs: 4 * 60_000,
  /** What comes back, as a multiple of the stake. Weights are out of 100;
   *  4 in 10 lose something, and the average is about ×1.3. */
  returns: [
    { mult: 0.3, weight: 20 },
    { mult: 0.8, weight: 20 },
    { mult: 1.2, weight: 25 },
    { mult: 1.6, weight: 20 },
    { mult: 2.5, weight: 11 },
    { mult: 5, weight: 4 },
  ] as const,
};

/** The Shuffler's bonus on manual shuffles. */
export interface Boost {
  bonus: number;
  startedAt: number;
  until: number;
  fee: number;
  /** Cash it has added so far. */
  extra: number;
}
/** The Fortune Teller's card. `card` is an index into FORTUNE.cards. */
export interface Fortune { card: number; startedAt: number; until: number; fee: number; extra: number }
/** Money out with the Investor. The result is drawn when it's handed over,
 *  so reloading can't change it. */
export interface Investment { stake: number; mult: number; backAt: number }
export interface OffersState { boost: Boost | null; fortune: Fortune | null; invest: Investment | null }

/** A timed deal ran out: what it cost and what it added. */
export interface OfferResult { kind: 'boost' | 'fortune'; fee: number; extra: number }

export const emptyOffers = (): OffersState => ({ boost: null, fortune: null, invest: null });

/** Read the saved offers back. Anything malformed is dropped. */
export function loadOffers(raw: unknown): OffersState {
  const out = emptyOffers();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Partial<Record<keyof OffersState, unknown>>;
  /** The object, if every one of these is a sane number. */
  const read = <K extends string>(o: unknown, keys: readonly K[]): Record<K, number> | null => {
    if (!o || typeof o !== 'object') return null;
    const src = o as Record<string, unknown>;
    const ok = keys.every((k) => typeof src[k] === 'number' && Number.isFinite(src[k]) && (src[k] as number) >= 0);
    return ok ? (Object.fromEntries(keys.map((k) => [k, src[k]])) as Record<K, number>) : null;
  };
  out.boost = read(r.boost, ['bonus', 'startedAt', 'until', 'fee', 'extra']);
  const f = read(r.fortune, ['card', 'startedAt', 'until', 'fee', 'extra']);
  out.fortune = f && FORTUNE.cards[f.card] ? f : null;
  out.invest = read(r.invest, ['stake', 'mult', 'backAt']);
  return out;
}

/** An index into `list`, by weight. */
function draw(list: readonly { weight: number }[], rng: () => number): number {
  let r = rng() * list.reduce((n, x) => n + x.weight, 0);
  const i = list.findIndex((x) => (r -= x.weight) < 0);
  return i < 0 ? list.length - 1 : i;
}
const pick = <T>(list: readonly T[], rng: () => number): number => Math.min(list.length - 1, Math.floor(rng() * list.length));

// ───────────────────────── The Shuffler ─────────────────────────

/** Spin both wheels: indexes into SHUFFLER.bonuses and SHUFFLER.lengthsMs. */
export function spinShuffler(rng: () => number = Math.random): { bonus: number; length: number } {
  return { bonus: pick(SHUFFLER.bonuses, rng), length: pick(SHUFFLER.lengthsMs, rng) };
}

export function startBoost(s: GameState, bonus: number, ms: number, fee: number, now = Date.now()): void {
  s.offers.boost = { bonus, startedAt: now, until: now + ms, fee, extra: 0 };
  s.markChanged();
}

export const boostActive = (s: GameState, now = Date.now()): boolean => !!s.offers.boost && s.offers.boost.until > now;

/** What a manual shuffle's pay is multiplied by. */
export const boostMult = (s: GameState, now = Date.now()): number => (boostActive(s, now) ? 1 + s.offers.boost!.bonus : 1);

// ───────────────────────── Fortune Teller ─────────────────────────

/** Three different cards to lay face down (indexes into FORTUNE.cards). */
export function dealFortunes(rng: () => number = Math.random): number[] {
  const deck = FORTUNE.cards.map((_, i) => i);
  return [0, 1, 2].map(() => deck.splice(pick(deck, rng), 1)[0]!);
}

export function startFortune(s: GameState, card: number, fee: number, now = Date.now()): void {
  s.offers.fortune = { card, startedAt: now, until: now + FORTUNE.lengthMs, fee, extra: 0 };
  s.markChanged();
}

/** The card in force, if there is one. */
export function activeFortune(s: GameState, now = Date.now()): FortuneCard | null {
  const f = s.offers.fortune;
  return f && f.until > now ? FORTUNE.cards[f.card]! : null;
}

// ───────────────────────── The Investor ─────────────────────────

/** Hand over the stake (already taken from cash). */
export function startInvestment(s: GameState, stake: number, now = Date.now(), rng: () => number = Math.random): void {
  s.offers.invest = { stake, mult: INVESTOR.returns[draw(INVESTOR.returns, rng)]!.mult, backAt: now + INVESTOR.awayMs };
  // 'purchase' saves the game at once: the cash and the investment together.
  s.events.emit('purchase', { kind: 'invest', cost: stake });
  s.markChanged();
}

/** The money is ready and the Investor is due back on the floor. */
export const investmentBack = (s: GameState, now = Date.now()): boolean => !!s.offers.invest && now >= s.offers.invest.backAt;

/** Take what came back. Pays once: the investment is gone before the cash lands. */
export function collectInvestment(s: GameState): { stake: number; paid: number; mult: number } | null {
  const v = s.offers.invest;
  if (!v) return null;
  s.offers.invest = null;
  const paid = payWager(s, v.stake, v.mult);
  s.events.emit('purchase', { kind: 'invest_back', cost: 0 });
  return { stake: v.stake, paid, mult: v.mult };
}

// ───────────────────────── Every shuffle ─────────────────────────

let paySum = 0;
let payCount = 0;

/** What one shuffle pays lately, before the chain or the Shuffler's bonus
 *  (0 until there have been a few). Lets a fee be put in shuffles. */
export const recentPay = (): number => (payCount >= 5 ? paySum / payCount : 0);

/** The engine calls this after each shuffle. `mult` is the chain × bonus it
 *  was paid with; `fortuneExtra` is what the Fortune Teller's card added. */
export function noteShufflePay(s: GameState, gained: number, manual: boolean, mult: number, fortuneExtra: number, now = Date.now()): void {
  // A running average over about the last 40 shuffles.
  if (payCount >= 40) { paySum *= 39 / 40; payCount *= 39 / 40; }
  paySum += (gained - fortuneExtra) / mult;
  payCount += 1;
  const { boost, fortune } = s.offers;
  if (fortune) fortune.extra += fortuneExtra;
  if (manual && boost && boostActive(s, now)) boost.extra += gained * (1 - 1 / (1 + boost.bonus));
}

/** End whatever has run out. Call a few times a second. */
export function tickOffers(s: GameState, now = Date.now()): void {
  for (const kind of ['boost', 'fortune'] as const) {
    const o = s.offers[kind];
    if (!o || now < o.until) continue;
    s.offers[kind] = null;
    s.events.emit('offerDone', { kind, fee: o.fee, extra: o.extra });
    s.markChanged();
  }
}
