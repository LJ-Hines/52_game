/**
 * Lucky Charms — won from the Pit Boss's reward boxes, kept for good, and
 * put on tables in the Manage tab.
 *
 * Every charm is for one poker hand or one suit ("Straights pay +60%"), in
 * one of five rarities. A rare handful work on every hand; so do all charms
 * won before Dec 2026, which kept what they did.
 *
 * What a hand or suit covers is the shared rule in boosts.ts. Charms on a
 * table add to each other, then multiply with the table's payout upgrade, its upgrades
 * and its pay table, so matching them is what makes a flush table.
 *
 * Bonus sizes: a charm for a hand that brings in little has to pay more to be
 * worth a slot. CHARMS.step is set so that on a plain table every type is
 * worth about 1.5-1.8% of the table's income per rarity step (the old
 * all-hands charms were 2%), and beats that once it matches the table.
 * `npm run sim:charms` prints the numbers.
 */
import type { Card } from '../core/Card';
import { payoutMult, type GameState, type TableState } from './state';
import { BOOST_HANDS, BOOST_LOOK, boostShare, boostSubject, isBoostTarget, isSuitTarget, type BoostHand, type BoostTarget } from './boosts';
import { charmMult } from './tables';
import { masteryMult } from './laps';
import { SUITS, type HandType, type Suit } from '../core/types';
import { CASINO_BONUSES } from './casinos';
import { payMults } from './payTables';

// ── Rarity ───────────────────────────────────────────────────────────────
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export const RARITY_ORDER: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
/** `steps`: how many times its type's step a charm of this rarity pays. */
export const RARITIES: Record<Rarity, { label: string; steps: number; color: string }> = {
  common:    { label: 'Common',    steps: 1, color: '#b0c3d9' },
  uncommon:  { label: 'Uncommon',  steps: 2, color: '#4b8bff' },
  rare:      { label: 'Rare',      steps: 3, color: '#9a5bff' },
  epic:      { label: 'Epic',      steps: 4, color: '#e040d0' },
  legendary: { label: 'Legendary', steps: 5, color: '#f0b232' },
};

// ── Types of charm ───────────────────────────────────────────────────────
export type CharmTarget = BoostTarget | 'All';

interface CharmDef {
  name: string;
  /** Bonus per rarity step (0.10 = +10% Common, +50% Legendary). */
  step: number;
  /** How often a box holds it, against the other weights. */
  weight: number;
}
/** Royal Flush has no charm of its own: Straight Flush charms cover it. */
export const CHARMS: Readonly<Partial<Record<CharmTarget, CharmDef>>> = Object.freeze({
  'One Pair':        { name: 'Pair Charm',            step: 0.10, weight: 10 },
  'Two Pair':        { name: 'Two Pair Charm',        step: 0.10, weight: 10 },
  'Three of a Kind': { name: 'Three of a Kind Charm', step: 0.10, weight: 10 },
  'Straight':        { name: 'Straight Charm',        step: 0.10, weight: 10 },
  'Flush':           { name: 'Flush Charm',           step: 0.10, weight: 10 },
  'Full House':      { name: 'Full House Charm',      step: 0.10, weight: 10 },
  'Four of a Kind':  { name: 'Four of a Kind Charm',  step: 0.50, weight: 8 },
  'Straight Flush':  { name: 'Straight Flush Charm',  step: 3.00, weight: 5 },
  Spades:            { name: 'Spade Charm',           step: 0.06, weight: 6 },
  Hearts:            { name: 'Heart Charm',           step: 0.06, weight: 6 },
  Diamonds:          { name: 'Diamond Charm',         step: 0.06, weight: 6 },
  Clubs:             { name: 'Club Charm',            step: 0.06, weight: 6 },
  All:               { name: 'Golden Crown',          step: 0.02, weight: 3 },
});
export const CHARM_TARGETS = Object.keys(CHARMS) as CharmTarget[];

export interface LuckyCharm { id: number; rarity: Rarity; target: CharmTarget; tableId: number | null; at: number }
/** What a charm is, without owning one (the reward box strip shows these). */
export type CharmKind = Pick<LuckyCharm, 'rarity' | 'target'>;

export function rollTarget(rnd = Math.random): CharmTarget {
  const total = CHARM_TARGETS.reduce((n, t) => n + CHARMS[t]!.weight, 0);
  let x = rnd() * total;
  for (const t of CHARM_TARGETS) { x -= CHARMS[t]!.weight; if (x < 0) return t; }
  return 'One Pair';
}
/** A saved charm's target. Charms from before targets worked on every hand, and still do. */
export function loadTarget(raw: unknown): CharmTarget {
  return isBoostTarget(raw) && CHARMS[raw] ? raw : 'All';
}

/** The charm's bonus on what it covers (0.6 = +60%). */
export function charmBonus(c: CharmKind): number {
  return (CHARMS[c.target]?.step ?? 0) * RARITIES[c.rarity].steps;
}
export function charmPct(c: CharmKind): string {
  return `+${Math.round(charmBonus(c) * 100)}%`;
}
export function charmName(c: CharmKind): string {
  return CHARMS[c.target]!.name;
}
/** Colour of the hand or suit it is for. */
export function charmColor(t: CharmTarget): string {
  return t === 'All' ? '#f0c674' : BOOST_LOOK[t].color;
}
/** Short enough for a slot on a phone. */
export function charmLabel(t: CharmTarget): string {
  switch (t) {
    case 'All': return 'All hands';
    case 'Three of a Kind': return '3 of a Kind';
    case 'Four of a Kind': return '4 of a Kind';
    case 'Straight Flush': return 'Str. Flushes';
    default: return BOOST_LOOK[t].plural;
  }
}
/** "Straights pay +60%", "Spade cards in winning hands pay +18%". */
export function charmText(c: CharmKind): string {
  if (c.target === 'All') return `Every hand pays ${charmPct(c)}`;
  if (isSuitTarget(c.target)) return `${boostSubject(c.target)} in winning hands pay ${charmPct(c)}`;
  return `${boostSubject(c.target)}${c.target === 'Straight Flush' ? ' and Royals' : ''} pay ${charmPct(c)}`;
}

// ── On a table ───────────────────────────────────────────────────────────
export function charmsOn(s: GameState, tableId: number): LuckyCharm[] {
  return s.pit.charms.filter((c) => c.tableId === tableId);
}
/** This table's Lucky Charm multiplier for a hand, or null with no charms on. */
export function luckyMults(s: GameState, tableId: number): ((hand: HandType, cards: readonly Card[]) => number) | null {
  // One entry per target: this runs for every scoring hand of every deck.
  const by = new Map<CharmTarget, number>();
  for (const c of s.pit.charms) if (c.tableId === tableId) by.set(c.target, (by.get(c.target) ?? 0) + charmBonus(c));
  if (!by.size) return null;
  const list = [...by];
  return (hand, cards) => {
    let m = 1;
    for (const [target, bonus] of list) m += target === 'All' ? bonus : bonus * boostShare(target, hand, cards);
    return m;
  };
}

/** Rough share of a plain table's income each hand brings in (Dec 2026 sims,
 *  steady from the Pit Boss on because Hand Upgrades grow together). */
const INCOME_SHARE: Record<BoostHand, number> = {
  'One Pair': 0.17, 'Two Pair': 0.17, 'Three of a Kind': 0.17, 'Straight': 0.165, 'Flush': 0.14,
  'Full House': 0.15, 'Four of a Kind': 0.032, 'Straight Flush': 0.0025, 'Royal Flush': 0.0005,
};
const one = (suit: Suit): { suit: Suit } => ({ suit });
/** Suits of a typical hand: all one suit, or two, two and one. */
const FLUSH_SUITS = SUITS.map((a) => [one(a)]);
const MIXED_SUITS = SUITS.flatMap((a) => SUITS.flatMap((b) => SUITS.flatMap((c) =>
  a < b && a !== c && b !== c ? [[one(a), one(a), one(b), one(b), one(c)]] : [])));
const suitsOf = (hand: BoostHand): { suit: Suit }[][] =>
  hand === 'Flush' || hand === 'Straight Flush' || hand === 'Royal Flush' ? FLUSH_SUITS : MIXED_SUITS;

/** About how much a charm would lift a table's income (0.03 = 3%), counting
 *  the table's payout upgrade, types and pay table. Used to place charms where they
 *  fit; the payout itself never reads it. */
export function charmFit(s: GameState, c: CharmKind, t: TableState): number {
  const bonus = charmBonus(c);
  if (c.target === 'All') return bonus;
  const suited = isSuitTarget(c.target);
  // With no suit types on the table, a suit is always a quarter of the cards.
  if (suited && !t.charms.some((id) => isSuitTarget(CASINO_BONUSES[id].target))) return bonus / 4;
  const pay = payMults(s, t.id);
  const tier = s.achievementTiers['casino_owner'] ?? 0;
  let total = 0, mine = 0;
  for (const hand of BOOST_HANDS) {
    const v = INCOME_SHARE[hand] * payoutMult(t, hand) * (pay?.[hand] ?? 1) * masteryMult(s, hand);
    if (!suited) {
      const typed = v * charmMult(t.charms, hand, tier);
      total += typed;
      mine += typed * boostShare(c.target, hand, []);
      continue;
    }
    // A Spade charm is worth more on a Spades Table: the same cards get both.
    const hands = suitsOf(hand);
    for (const cards of hands) {
      const typed = v * charmMult(t.charms, hand, tier, cards) / hands.length;
      total += typed;
      mine += typed * boostShare(c.target, hand, cards);
    }
  }
  return bonus * mine / total;
}
