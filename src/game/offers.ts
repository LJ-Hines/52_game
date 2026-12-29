/**
 * Offers: what the paying visitors sell, and what's running because of it.
 *
 *   The Shuffler    two wheels: how much more manual shuffles pay × how long
 *   The Card Shark  find the queen; each round is faster and pays more
 *   Fortune Teller  turn a card: the hand it names pays several times more
 *   The Investor    takes cash away, and brings back more or less of it later
 *
 * Every price and prize is in the tables below, set so that a visit is worth
 * about three minutes of the casino's pay (docs/PROGRESSION_TUNING.md, v15).
 * A player who spends as they go holds about one minute of pay in cash, so
 * prizes that were a share of cash came to next to nothing. Now they go by
 * what the casino makes (HOUSE), and only the price is a share of cash.
 *
 * DOM-free. main.ts ticks it, the visitors' windows (ui/VisitorModals.ts)
 * start things, and ui/OfferChip.ts shows what's running.
 */
import type { HandType } from '../core/types';
import type { GameState } from './state';
import { autoIntervalMs } from './trials';
import { payWager, type Stake } from './visitors';

export const HOUSE = {
  /** Stakes are a share of your cash, but of at least this many minutes of
   *  the casino's pay: the house puts up what your cash doesn't cover. */
  minMinutes: 6,
  /** ...and of at most this many, so hoarded cash can't snowball. */
  maxMinutes: 30,
  /** The Shuffler and the Fortune Teller never charge more than this. */
  feeMaxMinutes: 1,
};

export const SHUFFLER = {
  /** Fee as a share of current cash. */
  feeFraction: 0.1,
  /** First wheel: extra pay on manual shuffles (0.5 = +50%). Even odds. */
  bonuses: [0.5, 1, 2, 3] as const,
  /** Second wheel: how long it lasts. Even odds. */
  lengthsMs: [30_000, 60_000, 90_000, 120_000] as const,
};

export const SHARK = {
  feeFraction: 0.2,
  /** Find the queen to win stake × payout, then stop or try the next round. */
  rounds: [
    { payout: 2, swaps: 6, swapMs: 420 },
    { payout: 4, swaps: 9, swapMs: 270 },
    { payout: 8, swaps: 13, swapMs: 180 },
  ] as const,
};

export const FORTUNE = {
  feeFraction: 0.1,
  lengthMs: 180_000,
  /** What a card adds to everything the casino pays (1.25 = +125%). The less
   *  its hand has been earning, the more it's multiplied (cardMult), so every
   *  card is worth about the same whatever the tables are built for. */
  lift: 1.25,
  maxMult: 40,
  /** A hand that earns less than this share of the pay isn't dealt. */
  minShare: 0.02,
  /** Three of these are dealt face down. `mult` is for a casino that hasn't
   *  shuffled enough yet to tell. */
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
   *  15 in 100 lose something, and the average is about ×1.65. */
  returns: [
    { mult: 0.5, weight: 15 },
    { mult: 1, weight: 20 },
    { mult: 1.5, weight: 30 },
    { mult: 2, weight: 20 },
    { mult: 3, weight: 11 },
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
export interface Fortune { card: number; mult: number; startedAt: number; until: number; fee: number; extra: number }
/** Money out with the Investor. The result is drawn when it's handed over,
 *  so reloading can't change it. */
export interface Investment {
  /** What the player put in, and what's riding on it with the house's share. */
  paid: number;
  stake: number;
  mult: number;
  backAt: number;
}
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
  const card = f && FORTUNE.cards[f.card];
  // (Saves from before v15 have no `mult` or `paid`.)
  out.fortune = card ? { ...f, mult: read(r.fortune, ['mult'])?.mult ?? card.mult } : null;
  const i = read(r.invest, ['stake', 'mult', 'backAt']);
  out.invest = i && { ...i, paid: read(r.invest, ['paid'])?.paid ?? i.stake };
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

/** Three different cards to lay face down (indexes into FORTUNE.cards), of
 *  hands that earn something here. Short of three, the best earners fill in. */
export function dealFortunes(rng: () => number = Math.random): number[] {
  const share = (i: number): number => recentShare(FORTUNE.cards[i]!.hand) ?? 1;
  const all = FORTUNE.cards.map((_, i) => i).sort((a, b) => share(b) - share(a));
  const deck = all.filter((i, n) => n < 3 || share(i) >= FORTUNE.minShare);
  return [0, 1, 2].map(() => deck.splice(pick(deck, rng), 1)[0]!);
}

/** What a card multiplies its hand by in this casino right now. */
export function cardMult(card: number): number {
  const c = FORTUNE.cards[card]!;
  const share = recentShare(c.hand);
  if (share === null) return c.mult;
  const m = Math.min(FORTUNE.maxMult, 1 + FORTUNE.lift / Math.max(share, 1e-6));
  return m < 10 ? Math.round(m * 2) / 2 : Math.round(m);
}

export function startFortune(s: GameState, card: number, mult: number, fee: number, now = Date.now()): void {
  s.offers.fortune = { card, mult, startedAt: now, until: now + FORTUNE.lengthMs, fee, extra: 0 };
  s.markChanged();
}

/** The card in force, if there is one. */
export function activeFortune(s: GameState, now = Date.now()): { hand: HandType; mult: number } | null {
  const f = s.offers.fortune;
  return f && f.until > now ? { hand: FORTUNE.cards[f.card]!.hand, mult: f.mult } : null;
}

// ───────────────────────── The Investor ─────────────────────────

/** Hand over the stake (already taken from cash). */
export function startInvestment(s: GameState, stake: Stake, now = Date.now(), rng: () => number = Math.random): void {
  s.offers.invest = { paid: stake.paid, stake: stake.value, mult: INVESTOR.returns[draw(INVESTOR.returns, rng)]!.mult, backAt: now + INVESTOR.awayMs };
  // 'purchase' saves the game at once: the cash and the investment together.
  s.events.emit('purchase', { kind: 'invest', cost: stake.paid });
  s.markChanged();
}

/** The money is ready and the Investor is due back on the floor. */
export const investmentBack = (s: GameState, now = Date.now()): boolean => !!s.offers.invest && now >= s.offers.invest.backAt;

/** Take what came back. Pays once: the investment is gone before the cash lands. */
export function collectInvestment(s: GameState): { put: number; back: number; mult: number } | null {
  const v = s.offers.invest;
  if (!v) return null;
  s.offers.invest = null;
  const back = payWager(s, { paid: v.paid, value: v.stake }, v.mult);
  s.events.emit('purchase', { kind: 'invest_back', cost: 0 });
  return { put: v.paid, back, mult: v.mult };
}

// ───────────────────────── Every shuffle ─────────────────────────

let paySum = 0;
let payCount = 0;
/** What each hand type has paid lately (the last few hundred shuffles). */
const handPay = new Map<HandType, number>();
let handTotal = 0;
let handCount = 0;
/** Pay in the last few minutes of play, fading out over FLOW_MS. */
let flow = 0;
let flowAt = 0;
const FLOW_MS = 3 * 60_000;

/** Forget what pays lately: the player has moved to another casino. */
export function resetPay(): void {
  paySum = payCount = handTotal = handCount = flow = flowAt = 0;
  handPay.clear();
}

/** What one shuffle pays lately, before the chain or the Shuffler's bonus
 *  (0 until there have been a few). Lets a fee be put in shuffles. */
export const recentPay = (): number => (payCount >= 5 ? paySum / payCount : 0);

/** The share of all pay that comes from a hand type lately, or null when
 *  there have been too few shuffles to tell. */
export const recentShare = (hand: HandType): number | null =>
  (handCount >= 30 && handTotal > 0 ? (handPay.get(hand) ?? 0) / handTotal : null);

/** What the casino makes in a minute: Auto-Shuffle's pace, or what it has
 *  really been making lately if tapping brings in more. Visitors' own
 *  bonuses don't count. 0 until there have been a few shuffles. */
export function payPerMinute(s: GameState, now = Date.now()): number {
  const auto = s.shop.autoShuffleUnlocked ? (recentPay() * 60_000) / autoIntervalMs(s) : 0;
  const played = (flow * Math.exp(-Math.max(0, now - flowAt) / FLOW_MS) * 60_000) / FLOW_MS;
  return Math.max(auto, played);
}

/** The engine calls this after each shuffle. `mult` is the chain × bonus it
 *  was paid with, `paidBy` what each hand paid, and `fortuneExtra` what the
 *  Fortune Teller's card added. `live` is false while catching up on time
 *  away, when many shuffles land at once. */
export function noteShufflePay(
  s: GameState, gained: number, manual: boolean, mult: number, fortuneExtra: number,
  paidBy: Partial<Record<HandType, number>>, live: boolean, now = Date.now(),
): void {
  const { boost, fortune } = s.offers;
  const boosted = manual && !!boost && boostActive(s, now);
  // A challenge changes what pays: its shuffles say nothing about the casino's usual pay.
  if (!s.trials.active) {
    // One lucky shuffle (a Royal Flush) shouldn't set the visitors' stakes.
    const usual = recentPay();
    const plain = (gained - fortuneExtra) / mult;
    const counted = usual > 0 ? Math.min(plain, usual * 10) : plain;
    // A running average over about the last 40 shuffles.
    if (payCount >= 40) { paySum *= 39 / 40; payCount *= 39 / 40; }
    paySum += counted;
    payCount += 1;

    if (live) {
      flow = flow * Math.exp(-Math.max(0, now - flowAt) / FLOW_MS) + (counted * mult) / (boosted ? 1 + boost.bonus : 1);
      flowAt = now;
    }

    // Shares of pay, so growth in what a shuffle pays doesn't tilt them.
    if (gained > fortuneExtra) {
      const keep = handCount >= 300 ? 299 / 300 : 1;
      const lucky = fortune ? FORTUNE.cards[fortune.card]!.hand : null;
      for (const [k, v] of handPay) handPay.set(k, v * keep);
      for (const [k, v] of Object.entries(paidBy) as [HandType, number][]) {
        const own = k === lucky ? v - fortuneExtra : v;
        handPay.set(k, (handPay.get(k) ?? 0) + own / (gained - fortuneExtra));
      }
      handTotal = handTotal * keep + 1;
      handCount = handCount * keep + 1;
    }
  }

  if (fortune) fortune.extra += fortuneExtra;
  if (boosted) boost.extra += gained * (1 - 1 / (1 + boost.bonus));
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
