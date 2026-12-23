/**
 * Visitors — NPCs who walk into the casino and offer the player something.
 *
 * Job applicants walk in once the player owns 2 tables (Floor Manager:
 * missions, tip jars, hot tables, and the random visitors below), 6 tables
 * (Pit Boss: challenges, Lucky Charms and the table ×2 payouts) and 10
 * tables (Casino Manager: platinum and cashing out);
 * clicking one offers to hire them.
 *
 * The High Roller: click him and he offers a wager —
 *   • Coin Flip: call heads or tails; win = stake back ×2, lose = stake gone.
 *   • Ride the Bus: four guesses (red/black, odd/even, higher/lower than
 *     the last card, suit); all four right = stake back ×4.
 *
 * The Shuffler: pay 25% of your cash and he sets your shuffle chain to
 * 500 (the chain multiplier jumps to its cap). Keep shuffling to hold it.
 *
 * Cash Prize: pay 25% of your cash to spin a prize wheel; each slice pays
 * a multiple of what you paid (see PRIZE_WHEEL).
 *
 * This module is DOM-free: visitor state lives on GameState (UI-only, never
 * saved), the floor draws it, and the modal calls the wager helpers here.
 */
import type { GameState } from './state';
import { freshMissions } from './dailyHands';
import { Deck } from '../core/Deck';
import type { Card } from '../core/Card';
import type { Suit } from '../core/types';

export type VisitorKind = 'gambler' | 'shuffler' | 'prize' | 'applicant_floor' | 'applicant_pit' | 'applicant_casino';

/** Visitors who can wander in at random (applicants arrive on milestones). */
export const RANDOM_VISITORS: VisitorKind[] = ['gambler', 'shuffler', 'prize'];

/** Managers the player can hire. */
export type StaffRole = 'floor' | 'pit' | 'casino';
export const STAFF_ROLES: Record<StaffRole, {
  title: string;
  /** Tables owned before an applicant shows up. */
  tablesNeeded: number;
  /** Where they stand on the floor once hired. */
  post: 'left' | 'right' | 'centre';
  applicant: VisitorKind;
}> = {
  floor: { title: 'Floor Manager', tablesNeeded: 2, post: 'left', applicant: 'applicant_floor' },
  pit: { title: 'Pit Boss', tablesNeeded: 6, post: 'centre', applicant: 'applicant_pit' },
  casino: { title: 'Casino Manager', tablesNeeded: 10, post: 'right', applicant: 'applicant_casino' },
};
export const STAFF_ORDER: StaffRole[] = ['floor', 'pit', 'casino'];

/** The role a visitor is applying for, if they're an applicant. */
export function applicantRole(kind: VisitorKind): StaffRole | null {
  return kind === 'applicant_floor' ? 'floor' : kind === 'applicant_pit' ? 'pit' : kind === 'applicant_casino' ? 'casino' : null;
}
/** arriving → waiting → (busy while the modal game runs) → leaving → gone */
export type VisitorPhase = 'arriving' | 'waiting' | 'busy' | 'leaving';

export interface Visitor {
  id: number;
  kind: VisitorKind;
  phase: VisitorPhase;
  /** Date.now() when the current phase started. */
  phaseAt: number;
  /** Date.now() when he gives up waiting and walks out. */
  leaveAt: number;
}

export const VISITOR_TUNING = {
  /** Random arrivals (High Roller, The Shuffler, Cash Prize). They start once
   *  the Floor Manager teaches them at 4 tables (he walks the first one in). */
  randomEnabled: true,
  /** Time between arrivals (the first comes this long after the hire / a reload). */
  minGapMs: 5 * 60_000,
  maxGapMs: 7 * 60_000,
  /** How long he waits to be clicked before leaving. */
  waitMs: 75_000,
  /** Walk time from the entrance to his spot (and back out). */
  walkMs: 4_500,
};

export const VISITOR_NAMES: Record<VisitorKind, string> = {
  gambler: 'High Roller',
  shuffler: 'The Shuffler',
  prize: 'Cash Prize',
  applicant_floor: 'Job Applicant',
  applicant_pit: 'Job Applicant',
  applicant_casino: 'Job Applicant',
};

/** After a "not now" or being ignored, the next applicant comes this much later. */
export const APPLICANT_RETRY_MS = 3 * 60_000;
/** Earliest time the next applicant for each role may walk in. */
const nextApplicantAt: Record<StaffRole, number> = { floor: 0, pit: 0, casino: 0 };

/** Tables a role needs: fewer for the Floor Manager and Pit Boss with
 *  Staff Contracts LV2+ (the Casino Manager always needs 10). */
export function staffTablesNeeded(state: GameState, role: StaffRole): number {
  const extra = Math.max(0, (state.angel.levels['staff_contracts'] ?? 0) - 1);
  const base = STAFF_ROLES[role].tablesNeeded;
  if (role === 'floor') return extra > 0 ? 1 : base;
  if (role === 'pit') return Math.max(1, base - extra);
  return base;
}

/** The first role the player qualifies for but hasn't hired yet. */
export function openRole(state: GameState): StaffRole | null {
  for (const r of STAFF_ORDER) {
    if (!state.staff[r] && state.tables.length >= staffTablesNeeded(state, r)) return r;
  }
  return null;
}

/** Hire the applicant on the floor. They walk to their post (floor animates it). */
export function hireStaff(state: GameState, role: StaffRole): void {
  if (state.staff[role]) return;
  state.staff[role] = true;
  // The Casino Manager unlocks platinum: it counts money made from here on.
  // The first Floor Manager opens Missions: fresh sets, counted from now.
  if (role === 'floor' && !state.missionsUnlocked) {
    state.missionsUnlocked = true;
    state.daily = freshMissions('daily', state);
    state.weekly = freshMissions('weekly', state);
  }
  const v = state.visitor;
  if (v && applicantRole(v.kind) === role) {
    state.visitor = null;
    state.events.emit('visitor', { kind: v.kind, phase: 'gone' });
  }
  // 'purchase' saves the game straight away and plays the buy sound.
  state.events.emit('purchase', { kind: `staff_${role}`, cost: 0 });
  state.markChanged();
}

/** A random visitor kind that can turn up right now. */
export function pickRandomVisitor(state: GameState): VisitorKind {
  const pool = RANDOM_VISITORS.filter((k) => k !== 'shuffler' || state.shop.comboUnlocked);
  return pool[Math.floor(Math.random() * pool.length)]!;
}

/** The Floor Manager walks the first visitor in as an example (once per save).
 *  Returns false if someone is already on the floor. */
export function introVisitor(state: GameState, now = Date.now()): boolean {
  if (state.visitorIntroDone) return false;
  if (!spawnVisitor(state, pickRandomVisitor(state), now)) return false;
  state.visitorIntroDone = true;
  // The next one comes on the usual 5–7 minute clock from here.
  nextRandomAt = now + VISITOR_TUNING.minGapMs + Math.random() * (VISITOR_TUNING.maxGapMs - VISITOR_TUNING.minGapMs);
  return true;
}

/** "Not now": the applicant walks out; another tries again later. */
export function declineApplicant(state: GameState, role: StaffRole, now = Date.now()): void {
  nextApplicantAt[role] = now + APPLICANT_RETRY_MS;
  dismissVisitor(state);
}

/** DOM event the UI fires to jump to the Game tab when someone walks in. */
export const VISITOR_SHOW_EVENT = 'fx:visitor-show';

let nextId = 1;
let nextRandomAt = 0;

/** Bring a visitor in. Returns false if someone is already on the floor. */
export function spawnVisitor(state: GameState, kind: VisitorKind = 'gambler', now = Date.now()): boolean {
  if (state.visitor) return false;
  state.visitor = {
    id: nextId++,
    kind,
    phase: 'arriving',
    phaseAt: now,
    leaveAt: now + VISITOR_TUNING.walkMs + VISITOR_TUNING.waitMs,
  };
  state.events.emit('visitor', { kind, phase: 'arriving' });
  state.markChanged();
  return true;
}

function setPhase(state: GameState, phase: VisitorPhase, now = Date.now()): void {
  const v = state.visitor;
  if (!v || v.phase === phase) return;
  v.phase = phase;
  v.phaseAt = now;
  state.events.emit('visitor', { kind: v.kind, phase });
  state.markChanged();
}

/** The player clicked him: he stays put while the modal is open. */
export function engageVisitor(state: GameState): void {
  if (state.visitor && state.visitor.phase !== 'leaving') setPhase(state, 'busy');
}

/** Modal closed without playing ("maybe later"): back to waiting. */
export function releaseVisitor(state: GameState, now = Date.now()): void {
  const v = state.visitor;
  if (!v || v.phase !== 'busy') return;
  // Give the player a little longer if he was about to leave anyway.
  v.leaveAt = Math.max(v.leaveAt, now + 15_000);
  setPhase(state, 'waiting', now);
}

/** Done (played, or "not tonight"): he walks out. */
export function dismissVisitor(state: GameState): void {
  if (state.visitor && state.visitor.phase !== 'leaving') setPhase(state, 'leaving');
}

/** Can the player click him right now? */
export function visitorAvailable(state: GameState): boolean {
  const p = state.visitor?.phase;
  return p === 'arriving' || p === 'waiting';
}

/** Advance phases and roll random arrivals. Call about once a second. */
export function tickVisitors(state: GameState, now = Date.now(), opts: { canSpawn?: boolean } = {}): void {
  // Staff Contracts: staff sign straight back on, no applicant needed.
  if ((state.angel.levels['staff_contracts'] ?? 0) >= 1) {
    for (let role = openRole(state); role; role = openRole(state)) {
      hireStaff(state, role);
      state.events.emit('toast', { message: `✎ ${STAFF_ROLES[role].title.toUpperCase()} IS BACK ON CONTRACT`, variant: 'success' });
    }
  }
  const v = state.visitor;
  if (v) {
    if (v.phase === 'arriving' && now - v.phaseAt >= VISITOR_TUNING.walkMs) setPhase(state, 'waiting', now);
    else if (v.phase === 'waiting' && now >= v.leaveAt) setPhase(state, 'leaving', now);
    else if (v.phase === 'leaving' && now - v.phaseAt >= VISITOR_TUNING.walkMs) {
      const role = applicantRole(v.kind);
      if (role) nextApplicantAt[role] = Math.max(nextApplicantAt[role], now + APPLICANT_RETRY_MS);
      state.visitor = null;
      state.events.emit('visitor', { kind: v.kind, phase: 'gone' });
      state.markChanged();
    }
    return;
  }
  if (opts.canSpawn === false) return;
  // Job applicants arrive once the floor is big enough (2 / 6 / 10 tables).
  const role = openRole(state);
  if (role && now >= nextApplicantAt[role]) {
    spawnVisitor(state, STAFF_ROLES[role].applicant, now);
    return;
  }
  const { minGapMs, maxGapMs } = VISITOR_TUNING;
  // Guests come once the Floor Manager has taught them (at 4 tables).
  if (!VISITOR_TUNING.randomEnabled || !state.staff.floor || !state.fmLessons.visitors || state.tables.length < 4) { nextRandomAt = 0; return; }
  if (!nextRandomAt) { nextRandomAt = now + minGapMs + Math.random() * (maxGapMs - minGapMs); return; }
  if (now >= nextRandomAt) {
    // (The Shuffler only comes once the Shuffle Chain is unlocked.)
    spawnVisitor(state, pickRandomVisitor(state), now);
    nextRandomAt = now + minGapMs + Math.random() * (maxGapMs - minGapMs);
  }
}

// ───────────────────────── Wagers ─────────────────────────

export const GAMBLE = {
  /** Stake choices as a share of current cash. */
  stakeFractions: [0.1, 0.25, 0.5] as const,
  /** Below this the High Roller isn't interested. */
  minStake: 10,
  /** Win returns the stake ×this. */
  coinPayout: 2,
  busPayout: 4,
};

export function stakeFor(cash: number, fraction: number): number {
  return Math.max(0, Math.floor(cash * fraction));
}

/** Take the stake up front. Returns false if the player can't cover it. */
export function placeStake(state: GameState, stake: number): boolean {
  if (!(stake >= GAMBLE.minStake) || stake > state.cash) return false;
  state.cash -= stake;
  state.markChanged();
  return true;
}

/** Pay out a winning wager (stake × payout). Profit counts as earnings. */
export function payWager(state: GameState, stake: number, payout: number): number {
  const total = stake * payout;
  state.cash += total;
  const profit = total - stake;
  if (profit > 0) {
    state.stats.runMoney += profit;
    state.stats.lifetimeMoney += profit;
  }
  state.markChanged();
  return total;
}

// ─────────────────── The Shuffler / Cash Prize ───────────────────

export const SHUFFLER = {
  /** Fee as a share of current cash. */
  feeFraction: 0.25,
  /** Chain length he sets. */
  chain: 500,
  /** Extra time after his window closes to start shuffling. */
  graceMs: 5_000,
};

/** Cash Prize wheel: each slice pays fee × mult. Placeholder values. */
export const PRIZE = {
  feeFraction: 0.25,
  wheel: [0.25, 2, 0.5, 1.5, 0.75, 5, 1, 1.25] as const,
};

/** What a 25%-of-cash fee comes to right now. */
export function feeFor(cash: number, fraction: number): number {
  return stakeFor(cash, fraction);
}

/** Pick a wheel slice (uniform). */
export function spinPrizeWheel(rng: () => number = Math.random): number {
  return Math.min(PRIZE.wheel.length - 1, Math.floor(rng() * PRIZE.wheel.length));
}

export type CoinSide = 'heads' | 'tails';
export function flipCoin(rng: () => number = Math.random): CoinSide {
  return rng() < 0.5 ? 'heads' : 'tails';
}

/** Ace low (1) … King (13), for odd/even and higher/lower. */
export function rankValue(card: Card): number {
  switch (card.rank) {
    case 'A': return 1;
    case 'J': return 11;
    case 'Q': return 12;
    case 'K': return 13;
    default: return Number(card.rank);
  }
}

export type BusGuess =
  | { step: 0; pick: 'red' | 'black' }
  | { step: 1; pick: 'odd' | 'even' }
  | { step: 2; pick: 'higher' | 'lower' }
  | { step: 3; pick: Suit };

export const BUS_STEPS = [
  { label: 'RED OR BLACK?', short: 'COLOUR' },
  { label: 'ODD OR EVEN?', short: 'ODD/EVEN' },
  { label: 'HIGHER OR LOWER THAN THE LAST CARD?', short: 'HI/LO' },
  { label: 'WHICH SUIT?', short: 'SUIT' },
] as const;

/** One game of Ride the Bus: four cards dealt face down, one guess each. */
export class RideTheBus {
  readonly cards: Card[];
  step = 0;
  over = false;
  won = false;

  constructor(cards?: Card[]) {
    if (cards) this.cards = cards.slice(0, 4);
    else {
      const d = new Deck();
      d.shuffle();
      this.cards = d.cards.slice(0, 4);
    }
  }

  /** Is this guess right for the current card? (Ties on hi/lo lose.) */
  check(g: BusGuess): boolean {
    const c = this.cards[g.step]!;
    switch (g.step) {
      case 0: return (c.isRed ? 'red' : 'black') === g.pick;
      case 1: return (rankValue(c) % 2 === 1 ? 'odd' : 'even') === g.pick;
      case 2: {
        const prev = rankValue(this.cards[1]!);
        const v = rankValue(c);
        return g.pick === 'higher' ? v > prev : v < prev;
      }
      case 3: return c.suit === g.pick;
    }
  }

  /** Make the guess for the current step. */
  guess(g: BusGuess): { correct: boolean; card: Card } {
    if (this.over || g.step !== this.step) throw new Error('RideTheBus: out-of-turn guess');
    const card = this.cards[this.step]!;
    const correct = this.check(g);
    if (!correct) { this.over = true; return { correct, card }; }
    this.step++;
    if (this.step === 4) { this.over = true; this.won = true; }
    return { correct, card };
  }
}
