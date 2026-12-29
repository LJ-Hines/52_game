/**
 * House Rules: a whole run played under one limit, from its first deal to the
 * cash-out. The Challenges in trials.ts last minutes; these last a run.
 *
 *   - The player picks a rule on the Challenges tab. It starts with the next
 *     run, or straight away while the run is still young (YOUNG_RUN_MS).
 *   - A run under a rule needs one full Hands book to cash out, even where a
 *     normal run needs two. Cashing out beats the rule: RULE_CHIPS extra
 *     platinum and a reward that lasts for good.
 *   - It can't be lost, only dropped: the run then goes on as a normal one,
 *     with the normal number of books.
 *   - Each rule is beaten once, so one-book runs can't be farmed.
 *
 * Every rule leaves hands findable: the Hands book counts every hand dealt,
 * whether or not it pays (see _shuffleLine). `RULE=<id>` in
 * scripts/sim-campaign.ts plays each one to its cash-out.
 *
 * DOM-free. GameState owns `house`; shuffle.ts, purchase.ts and visitors.ts
 * ask here what the rule in force forbids.
 */
import type { Card } from '../core/Card';
import type { HandType } from '../core/types';
import { TWO_ROUND_CASH_OUTS } from './angelPrestige';
import { emptyCollection, collectionTotals } from './handCollection';
import { bonusHandMods, bonusPrice, bonusTableCap, handicapOn } from './bonusRun';
import type { GameState, TableState } from './state';

export type RuleId = 'one_table' | 'spades_only' | 'no_pairs' | 'short_stack' | 'one_hand' | 'no_staff';
/** Easiest first: under the simulator's fourth run they take 3.1, 3.4, 3.9, 4.1,
 *  4.5 and 4.9 hours (a normal fourth run, with two books: 4.3). */
export const RULE_IDS: readonly RuleId[] = ['no_staff', 'short_stack', 'one_hand', 'no_pairs', 'spades_only', 'one_table'];

/** Extra platinum for cashing out under a rule. */
export const RULE_CHIPS = 2;
/** A run this young can still be put under a rule. */
export const YOUNG_RUN_MS = 15 * 60_000;
/** Short Stack: decks a table holds. */
export const SHORT_STACK_DECKS = 13;

/** What beating each rule is worth, for good. */
export const RULE_REWARD = {
  spades: 0.30, bigHands: 0.20, startMultiHand: 2, deckDiscount: 0.25, everyHand: 0.15, tableOne: 0.50,
} as const;

export interface RuleDef {
  name: string;
  icon: string;
  /** The limit, as the player reads it. */
  rule: string;
  reward: string;
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;

export const RULES: Record<RuleId, RuleDef> = {
  spades_only: {
    name: 'Spades Only', icon: '♠',
    rule: 'Only spades pay. A hand pays its share for each spade in it, and a hand with no spades pays nothing.',
    reward: `Hands with a spade in them pay +${pct(RULE_REWARD.spades)}`,
  },
  no_pairs: {
    name: 'No Pairs', icon: '≠',
    rule: 'One Pair and Two Pair pay nothing. Live off Three of a Kind and better.',
    reward: `Three of a Kind and better pay +${pct(RULE_REWARD.bigHands)}`,
  },
  one_hand: {
    name: 'One Hand Each', icon: '1',
    rule: 'Every deck scores one hand a shuffle. No Multi-Hand on any table.',
    reward: `New tables open with ${RULE_REWARD.startMultiHand} Multi-Hand levels`,
  },
  short_stack: {
    name: 'Short Stack', icon: '▤',
    rule: `Every table stops at ${SHORT_STACK_DECKS} decks, so none of them can fill up.`,
    reward: `Decks cost ${pct(RULE_REWARD.deckDiscount)} less`,
  },
  no_staff: {
    name: 'Self-Service', icon: '∅',
    rule: 'No managers will work for you, so you go without everything they bring.',
    reward: `Every hand pays +${pct(RULE_REWARD.everyHand)}`,
  },
  one_table: {
    name: 'Table for One', icon: '▣',
    rule: 'The floor holds one table for the whole run.',
    reward: `Table 1 pays +${pct(RULE_REWARD.tableOne)}`,
  },
};

export interface HouseState {
  /** The rule this run is played under. */
  active: RuleId | null;
  /** Picked for the next run. */
  next: RuleId | null;
  /** Rules beaten, for good. */
  done: RuleId[];
}
export const emptyHouse = (): HouseState => ({ active: null, next: null, done: [] });

export function loadHouse(raw: unknown): HouseState {
  const out = emptyHouse();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Partial<Record<keyof HouseState, unknown>>;
  if (Array.isArray(r.done)) { const done = r.done; out.done = RULE_IDS.filter((id) => done.includes(id)); }
  const open = (v: unknown): RuleId | null => RULE_IDS.find((id) => id === v && !out.done.includes(id)) ?? null;
  out.active = open(r.active);
  out.next = open(r.next);
  if (out.next === out.active) out.next = null;
  return out;
}

// ── Picking, dropping, beating ───────────────────────────────────────────

/** They open when runs start needing two books: by then every run is alike.
 *  Their shelf is in the Challenges tab, so that has to be open too. */
export const houseRulesOpen = (s: GameState): boolean => s.challengesOpen && (s.angel.cashOuts ?? 0) >= TWO_ROUND_CASH_OUTS;
/** In force, as this run's House Rule or as a bonus run's handicap. */
export const ruleOn = (s: GameState, id: RuleId): boolean => s.house.active === id || handicapOn(s, id);
export const ruleBeaten = (s: GameState, id: RuleId): boolean => s.house.done.includes(id);

/** Can a rule still be put on the run that's under way? */
export function runIsYoung(s: GameState, now = Date.now()): boolean {
  return !s.house.active && s.runRounds === 0 && now - s.runStartedAt < YOUNG_RUN_MS;
}
export function canPickRule(s: GameState, id: RuleId): boolean {
  return houseRulesOpen(s) && !ruleBeaten(s, id) && s.house.active !== id;
}
/** Pick a rule for the next run, or take the pick back. */
export function pickRule(s: GameState, id: RuleId): boolean {
  if (!canPickRule(s, id)) return false;
  s.house.next = s.house.next === id ? null : id;
  s.events.emit('houseRule', { phase: 'pick', id });
  s.markChanged();
  return true;
}
/** Put a rule on a run that has only just begun. What the rule forbids is
 *  taken off the floor, and the Hands book starts again so the whole of it is
 *  found under the rule. */
export function startRuleNow(s: GameState, id: RuleId, now = Date.now()): boolean {
  if (!canPickRule(s, id) || !runIsYoung(s, now)) return false;
  s.house.active = id;
  s.house.next = null;
  s.tables = s.tables.slice(0, s.tableCap);
  const open = (tableId: number | null): boolean => s.tables.some((t) => t.id === tableId);
  for (const t of s.tables) fitTable(s, t);
  for (const c of s.pit.charms) if (!open(c.tableId)) c.tableId = null;
  if (!open(s.activeTableId)) s.activeTableId = s.tables[0]!.id;
  if (!open(s.floorOpenTableId)) s.floorOpenTableId = null;
  // Managers apply again, if the rule lets them.
  s.staff = { floor: false, pit: false, casino: false };
  s.pit.active = null;
  s.pit.offer = null;
  s.hotCall = null;
  s.trials.active = null;
  s.handsBanked += collectionTotals(s.handCollection).discovered;
  s.handCollection = emptyCollection();
  s.events.emit('houseRule', { phase: 'start', id });
  s.markChanged();
  return true;
}
export function dropRule(s: GameState): void {
  const id = s.house.active;
  if (!id) return;
  s.house.active = null;
  s.events.emit('houseRule', { phase: 'drop', id });
  s.markChanged();
}
/** At a cash-out: the rule played under is beaten and the picked one begins. */
export function turnRules(s: GameState): void {
  const { active, next } = s.house;
  if (active && !ruleBeaten(s, active)) s.house.done = [...s.house.done, active];
  s.house.active = next;
  s.house.next = null;
}
/** Extra platinum this run's cash-out pays for its rule. */
export const ruleChips = (s: GameState): number => (s.house.active ? RULE_CHIPS : 0);

// ── What a rule forbids ──────────────────────────────────────────────────

/** Tables the rule allows. */
export const ruleTableCap = (s: GameState): number => (ruleOn(s, 'one_table') ? 1 : bonusTableCap(s));
/** Decks a table may hold. */
export const ruleDeckCap = (s: GameState): number => (ruleOn(s, 'short_stack') ? SHORT_STACK_DECKS : Infinity);
export const ruleBlocksMultiHand = (s: GameState): boolean => ruleOn(s, 'one_hand');

/** Take off a table what the rule doesn't allow. */
export function fitTable(s: GameState, t: TableState): void {
  if (t.lines.length > ruleDeckCap(s)) t.lines = t.lines.slice(0, ruleDeckCap(s));
  if (ruleBlocksMultiHand(s)) t.multiHand = 0;
  if (ruleOn(s, 'no_staff')) { t.luckySlots = 0; t.tips = 0; t.tipMs = 0; }
}

/** Why the shop won't sell something, while a rule is on. */
export function ruleReason(s: GameState): string {
  if (s.bonusRun) return 'Not in this bonus run';
  return s.house.active ? `Not under this run's House Rule, ${RULES[s.house.active].name}` : '';
}

// ── Pay: the rule in force and the rewards of beaten ones ────────────────

const SMALL: readonly HandType[] = ['One Pair', 'Two Pair'];
const spades = (cards: readonly Card[]): number => cards.reduce((n, c) => n + (c.suit === 'Spades' ? 1 : 0), 0);

/** Worked out once per shuffle, asked for every hand. Fields are left out when
 *  they have nothing to do. */
export function ruleHandMods(s: GameState): {
  filter?: (type: HandType, cards: Card[]) => boolean;
  mult?: (type: HandType, cards: Card[]) => number;
} {
  const out: ReturnType<typeof ruleHandMods> = {};
  if (ruleOn(s, 'spades_only')) out.filter = (_t, cards) => spades(cards) > 0;
  else if (ruleOn(s, 'no_pairs')) out.filter = (t) => !SMALL.includes(t);

  const bonus = bonusHandMods(s);
  if (bonus.filter) out.filter = bonus.filter;

  const share = ruleOn(s, 'spades_only');
  const spadeBonus = ruleBeaten(s, 'spades_only') ? RULE_REWARD.spades : 0;
  const bigBonus = ruleBeaten(s, 'no_pairs') ? RULE_REWARD.bigHands : 0;
  const all = ruleBeaten(s, 'no_staff') ? 1 + RULE_REWARD.everyHand : 1;
  if (share || spadeBonus || bigBonus || all !== 1 || bonus.mult) {
    out.mult = (type, cards) => {
      let m = bonus.mult ? all * bonus.mult(type) : all;
      if (bigBonus && !SMALL.includes(type)) m *= 1 + bigBonus;
      if (share) m *= spades(cards) / cards.length;
      else if (spadeBonus && spades(cards) > 0) m *= 1 + spadeBonus;
      return m;
    };
  }
  return out;
}
/** Table for One's reward. */
export const ruleTableMult = (s: GameState, tableId: number): number =>
  (tableId === 1 && ruleBeaten(s, 'one_table') ? 1 + RULE_REWARD.tableOne : 1);
/** Short Stack's reward. */
export const ruleDeckPrice = (s: GameState): number =>
  (ruleBeaten(s, 'short_stack') ? 1 - RULE_REWARD.deckDiscount : 1) * bonusPrice(s);
/** One Hand Each's reward: Multi-Hand levels a new table opens with. */
export const startMultiHand = (s: GameState): number =>
  (ruleBeaten(s, 'one_hand') && !ruleBlocksMultiHand(s) ? RULE_REWARD.startMultiHand : 0);
