/**
 * Run bounties: platinum for things only a long run reaches.
 *
 * They open with the Challenges tab, which they sit at the bottom of. Nothing to
 * switch on: each counts by itself from the start of a run, pays one chip a
 * tier the moment it's reached, and starts again with the next run. The chips
 * join the run's platinum (`state.runBonusChips`) and are banked at the cash-out.
 *
 * Targets were set against scripts/sim-campaign.ts (LOG=1): the first tiers
 * land around a run's second round, the second tiers in its third round or
 * once a few talents are in.
 *
 * DOM-free: main.ts ticks it, ChallengesPanel draws it.
 */
import { tableUpgradesOpen, ANGEL_UPGRADES } from './angelPrestige';
import type { GameState } from './state';
import { formatMoney } from '../utils/format';

export type BountyId = 'royals' | 'money' | 'level' | 'pit';
export const BOUNTY_IDS: readonly BountyId[] = ['royals', 'money', 'level', 'pit'];
/** Platinum each tier pays. */
export const BOUNTY_CHIPS = 1;

export interface BountyDef {
  name: string;
  icon: string;
  /** Which picture hangs in its window (cardArt.ts). */
  art: string;
  desc: string;
  targets: readonly number[];
  goal: (n: number) => string;
  have: (s: GameState) => number;
  show: (n: number) => string;
  /** Why it can't be worked on yet. */
  blocked?: (s: GameState) => string | null;
}

const count = (n: number): string => Math.floor(n).toLocaleString('en-US');

export const BOUNTIES: Record<BountyId, BountyDef> = {
  royals: {
    name: 'Royal Run', icon: '♛', art: 'royal_flush', targets: [150, 400],
    desc: 'Royal Flushes found on any table this run, scored or not.',
    goal: (n) => `Find ${count(n)} Royal Flushes in one run`,
    have: (s) => s.stats.royalFlushesFound - s.bounties.royalsFrom, show: count,
  },
  money: {
    name: 'Big Earner', icon: '$', art: 'money_bags', targets: [50e9, 1e12],
    desc: 'All the money this run has made, spent or not. Money made while you were away doesn\'t count.',
    goal: (n) => `Earn ${formatMoney(n)} in one run`,
    have: (s) => s.stats.runMoney - s.bounties.awayMoney, show: formatMoney,
  },
  level: {
    name: 'Star Table', icon: '★', art: 'casino_owner', targets: [2, 4],
    desc: 'Fill a table to 52 decks and upgrade it to raise its level. A table from an earlier run doesn\'t count.',
    goal: (n) => `Get one table to level ${n}`,
    have: (s) => 1 + Math.max(0, ...s.tables.filter((t) => !t.kept).map((t) => t.charms.length)), show: (n) => `Level ${n}`,
    blocked: (s) => tableUpgradesOpen(s.angel.levels) ? null : `Learn ${ANGEL_UPGRADES.table_upgrades!.name} in the Talent Ledger`,
  },
  pit: {
    name: "Boss's Favourite", icon: '◎', art: 'challenge_champion', targets: [5, 15],
    desc: 'Click the Pit Boss on the casino floor to take one on.',
    goal: (n) => `Beat ${count(n)} Pit Boss challenges in one run`,
    have: (s) => s.pit.completed - s.bounties.pitFrom, show: count,
  },
};
export const BOUNTY_TIERS = BOUNTY_IDS.reduce((n, id) => n + BOUNTIES[id].targets.length, 0);

export interface BountiesState {
  /** Tiers paid this run. */
  paid: Record<BountyId, number>;
  /** Lifetime counts when the run began. */
  royalsFrom: number;
  pitFrom: number;
  /** Cash this run made while the player was away (Big Earner leaves it out). */
  awayMoney: number;
}

/** A fresh set, counting from now. */
export function freshBounties(royals = 0, pitWins = 0): BountiesState {
  return { paid: { royals: 0, money: 0, level: 0, pit: 0 }, royalsFrom: royals, pitFrom: pitWins, awayMoney: 0 };
}
/** Cash from a trip away: it counts as the run's money, but not for a bounty. */
export function noteAwayCash(s: GameState, amount: number): void {
  s.bounties.awayMoney += amount;
}
/** Saves from before bounties start counting from where they are. */
export function loadBounties(raw: unknown, royals: number, pitWins: number): BountiesState {
  const out = freshBounties(royals, pitWins);
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Partial<BountiesState>;
  const num = (v: unknown): number => Math.max(0, Math.floor(Number(v) || 0));
  for (const id of BOUNTY_IDS) out.paid[id] = Math.min(BOUNTIES[id].targets.length, num(r.paid?.[id]));
  out.royalsFrom = Math.min(royals, num(r.royalsFrom));
  out.pitFrom = Math.min(pitWins, num(r.pitFrom));
  out.awayMoney = num(r.awayMoney);
  return out;
}

export function bountiesOpen(s: GameState): boolean {
  return s.challengesOpen && (s.angel.cashOuts ?? 0) > 0;
}
export function bountiesPaid(s: GameState): number {
  return BOUNTY_IDS.reduce((n, id) => n + s.bounties.paid[id], 0);
}

/** Pay any tier that has been reached. Call about once a second. */
export function tickBounties(s: GameState): void {
  if (!bountiesOpen(s)) return;
  for (const id of BOUNTY_IDS) {
    const def = BOUNTIES[id];
    if (def.blocked?.(s)) continue;
    const have = def.have(s);
    for (let next = def.targets[s.bounties.paid[id]]; next !== undefined && have >= next; next = def.targets[s.bounties.paid[id]]) {
      s.bounties.paid[id] += 1;
      s.runBonusChips += BOUNTY_CHIPS;
      s.events.emit('bounty', { id, tier: s.bounties.paid[id] });
      s.markChanged();
    }
  }
}
