/**
 * Visitors — NPCs who walk into the casino and offer the player something.
 *
 * Job applicants walk in once the player owns 2 tables (Floor Manager:
 * missions, tip jars, hot tables, and the random visitors below), 6 tables
 * (Pit Boss: challenges and Lucky Charms) and 10
 * tables (Casino Manager: pay tables);
 * clicking one offers to hire them. That happens once per manager: in later
 * runs, and in bonus runs, they join by themselves (signStaffOn).
 *
 * The High Roller: click him and he offers a wager —
 *   • Coin Flip: call heads or tails; win = stake back ×2.5, lose = it's gone.
 *   • Ride the Bus: four guesses (red/black, odd/even, higher/lower than
 *     the last card, suit); each one right pays more, all four ×12.
 *
 * Cash Prize: pay 25% of your cash to spin a prize wheel; each slice pays
 * a multiple of the stake (see PRIZE).
 *
 * The house tops up every stake (stakeFor), so these are worth playing with
 * empty pockets too.
 *
 * The Shuffler, the Card Shark, the Fortune Teller and the Investor: see
 * offers.ts. The Investor comes twice: once to take the money, and again to
 * bring it back, when he waits as long as it takes.
 *
 * This module is DOM-free: visitor state lives on GameState (UI-only, never
 * saved), the floor draws it, and the modal calls the wager helpers here.
 */
import type { GameState } from './state';
import { handUpgradesOpen } from './angelPrestige';
import { freshMissions } from './dailyHands';
import { ruleOn } from './houseRules';
import { HOUSE, investmentBack, payPerMinute } from './offers';
import { Deck } from '../core/Deck';
import type { Card } from '../core/Card';
import type { Suit } from '../core/types';
import { TALENT, faceMult, kingNow, noteDealt } from './talentFx';

export type VisitorKind = 'gambler' | 'shuffler' | 'prize' | 'shark' | 'fortune' | 'investor' | 'applicant_floor' | 'applicant_pit' | 'applicant_casino';

/** Visitors who can wander in at random (applicants arrive on milestones).
 *  Take one out of this list and they stop coming. */
export const RANDOM_VISITORS: VisitorKind[] = ['gambler', 'shuffler', 'prize', 'shark', 'fortune', 'investor'];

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
  /** Random arrivals (RANDOM_VISITORS). They start once
   *  the Floor Manager teaches them at 4 tables, after the first Rush Hour
   *  (he walks the first one in). */
  randomEnabled: true,
  /** Time between arrivals (the first comes this long after a reload). */
  gapMs: 5 * 60_000,
  /** How long he waits to be clicked before leaving. */
  waitMs: 75_000,
  /** Walk time from the entrance to his spot (and back out). */
  walkMs: 4_500,
};

export const VISITOR_NAMES: Record<VisitorKind, string> = {
  gambler: 'High Roller',
  shuffler: 'The Shuffler',
  prize: 'Cash Prize',
  shark: 'The Card Shark',
  fortune: 'Fortune Teller',
  investor: 'The Investor',
  applicant_floor: 'Job Applicant',
  applicant_pit: 'Job Applicant',
  applicant_casino: 'Job Applicant',
};

/** Valet Parking (Pro Shop): each level brings the next guest sooner. Reset
 *  at a cash-out like the rest of the shop. Four levels stop at 3 minutes,
 *  so there's always a quiet spell between guests. */
export const VALET = {
  max: 4,
  cutMs: 30_000,
  /** Level n+1 costs base × growth^n: the first comes in reach soon after
   *  visitors do (4 tables), each later one two tables or so after the last. */
  base: 5_000_000,                 // was $30M
  growth: 8,
};
export const valetCost = (level: number): number => VALET.base * Math.pow(VALET.growth, level);
export const visitorGapMs = (level: number): number => VISITOR_TUNING.gapMs - VALET.cutMs * level;

/** Guests come once the Floor Manager has taught them (at 4 tables). */
export function visitorsOpen(state: GameState): boolean {
  return state.staff.floor && state.fmLessons.visitors && state.tables.length >= 4;
}

/** After an applicant leaves (e.g. the floor was reset), the next one comes this much later. */
export const APPLICANT_RETRY_MS = 3 * 60_000;
/** Earliest time the next applicant for each role may walk in. */
const nextApplicantAt: Record<StaffRole, number> = { floor: 0, pit: 0, casino: 0 };

/** Tables a role needs: fewer for the Floor Manager and Pit Boss with
 *  Staff Contracts (the Casino Manager needs 10, or 6 in The Boutique). */
export function staffTablesNeeded(state: GameState, role: StaffRole): number {
  const extra = Math.max(0, state.angel.levels['staff_contracts'] ?? 0);
  // (The Boutique is small, and has all three.)
  const base = Math.min(STAFF_ROLES[role].tablesNeeded, kingNow(state) === 'the_boutique' ? TALENT.boutique.tables : Infinity);
  if (role === 'floor') return extra > 0 ? 1 : base;
  if (role === 'pit') return Math.max(1, base - extra);
  return base;
}

/** Is a role out of reach for the whole run, under its House Rule? */
export function staffRuledOut(state: GameState, role: StaffRole): boolean {
  // A bonus run is too short for the Pit Boss's boxes and the pay tables.
  if (state.bonusRun && role !== 'floor') return true;
  return ruleOn(state, 'no_staff') || (ruleOn(state, 'one_table') && staffTablesNeeded(state, role) > 1);
}

/** Do Hand Upgrades count hits and pay? Only with their talent (docs v33).
 *  Without it, after a talent reset, the tiers rest. */
export function handUpgradesOn(state: GameState): boolean {
  return handUpgradesOpen(state.angel.levels);
}
/** Are there Hand Upgrades for a cash-out to take tiers from? */
export function handTiersAtStake(state: GameState): boolean {
  return handUpgradesOn(state) || Object.values(state.handUpgrades).some((r) => r.tier > 0);
}

/** Is a role unfilled, allowed, and the floor big enough for it? */
function canHire(state: GameState, role: StaffRole): boolean {
  return !state.staff[role] && !staffRuledOut(state, role) && state.tables.length >= staffTablesNeeded(state, role);
}

/** The first role the player qualifies for but hasn't hired yet. */
export function openRole(state: GameState): StaffRole | null {
  for (const r of STAFF_ORDER) {
    if (canHire(state, r)) return r;
  }
  return null;
}

/** Hire the applicant on the floor. They walk to their post (floor animates it). */
export function hireStaff(state: GameState, role: StaffRole): void {
  if (state.staff[role]) return;
  state.staff[role] = true;
  state.staffMet[role] = true;
  // The first Casino Manager opens pay tables, for good.
  if (role === 'casino') state.payTablesOpen = true;
  // The first Floor Manager opens Missions: fresh sets, counted from now.
  if (role === 'floor' && !state.missionsUnlocked && !state.bonusRun) {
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

/** Managers the player has hired before join as soon as there are tables
 *  enough, with no applicant or window. Someone new still applies in person
 *  and gets introduced, except in a bonus run, where nobody does. */
export function signStaffOn(state: GameState): void {
  for (const role of STAFF_ORDER) {
    if ((state.staffMet[role] || state.bonusRun) && canHire(state, role)) hireStaff(state, role);
  }
}

/** Visitors still to come before anyone comes twice. */
let bag: VisitorKind[] = [];
let lastRandom: VisitorKind | null = null;

/** Who turns up next: everyone once, in a random order, then round again
 *  (never the same visitor twice running). */
export function pickRandomVisitor(state: GameState, rng: () => number = Math.random): VisitorKind {
  // (No new pitch from the Investor while he's out with your money.)
  const free = (k: VisitorKind): boolean => k !== 'investor' || !state.offers.invest;
  if (!bag.some(free)) bag = RANDOM_VISITORS.slice();
  const ready = bag.filter(free);
  const pool = ready.length > 1 ? ready.filter((k) => k !== lastRandom) : ready;
  const kind = pool[Math.floor(rng() * pool.length)]!;
  bag = bag.filter((k) => k !== kind);
  lastRandom = kind;
  return kind;
}

/** The Floor Manager walks the first visitor in as an example (once per save).
 *  Returns false if someone is already on the floor. */
export function introVisitor(state: GameState, now = Date.now()): boolean {
  if (state.visitorIntroDone) return false;
  if (state.visitor || !spawnVisitor(state, pickRandomVisitor(state), now)) return false;
  state.visitorIntroDone = true;
  lastRandomAt = now;
  return true;
}

/** DOM event the UI fires to jump to the Game tab when someone walks in. */
export const VISITOR_SHOW_EVENT = 'fx:visitor-show';

let nextId = 1;
/** When the wait for the next random visitor began (0 = not waiting). */
let lastRandomAt = 0;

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

/** Waits until clicked: job applicants can't be turned away, and the Investor
 *  doesn't leave with your money. */
export function visitorStays(state: GameState, kind: VisitorKind): boolean {
  return !!applicantRole(kind) || (kind === 'investor' && !!state.offers.invest);
}

/** Can the player click him right now? */
export function visitorAvailable(state: GameState): boolean {
  const p = state.visitor?.phase;
  return p === 'arriving' || p === 'waiting';
}

/** Advance phases and roll random arrivals. Call about once a second. */
export function tickVisitors(state: GameState, now = Date.now(), opts: { canSpawn?: boolean } = {}): void {
  signStaffOn(state);
  const v = state.visitor;
  if (v) {
    // The run ended, or a House Rule began, while they waited: the job is gone.
    const job = applicantRole(v.kind);
    if (job && visitorAvailable(state) && !canHire(state, job)) { dismissVisitor(state); return; }
    if (v.phase === 'arriving' && now - v.phaseAt >= VISITOR_TUNING.walkMs) setPhase(state, 'waiting', now);
    else if (v.phase === 'waiting' && now >= v.leaveAt && !visitorStays(state, v.kind)) setPhase(state, 'leaving', now);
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
  // The Investor is back with your money.
  if (investmentBack(state, now)) { spawnVisitor(state, 'investor', now); return; }
  // Job applicants arrive once the floor is big enough (2 / 6 / 10 tables).
  const role = openRole(state);
  if (role && now >= nextApplicantAt[role]) {
    spawnVisitor(state, STAFF_ROLES[role].applicant, now);
    return;
  }
  if (!VISITOR_TUNING.randomEnabled || !visitorsOpen(state)) { lastRandomAt = 0; return; }
  if (!lastRandomAt) { lastRandomAt = now; return; }
  if (now - lastRandomAt >= visitorGapMs(state.shop.valetTier)) {
    spawnVisitor(state, pickRandomVisitor(state), now);
    lastRandomAt = now;
  }
}

// ───────────────────────── Wagers ─────────────────────────

export const GAMBLE = {
  /** Stake choices as a share of current cash. */
  stakeFractions: [0.1, 0.25, 0.5] as const,
  /** Below this the High Roller isn't interested. */
  minStake: 10,
  /** Win returns the stake ×this. */
  coinPayout: 2.5,
  /** Ride the Bus: the stake ×this for 0, 1, 2, 3 or all 4 cards right. */
  busPayouts: [0, 0.5, 1.5, 3, 12] as const,
};

/** What the player puts in, and what's riding on it once the house has
 *  topped it up. Payouts multiply `value`; a loss only costs `paid`. */
export interface Stake { paid: number; value: number }

/** A share of the player's cash, played as a share of at least HOUSE.minMinutes
 *  of the casino's pay (and at most HOUSE.maxMinutes, cash and all). */
export function stakeFor(state: GameState, fraction: number, kind: VisitorKind): Stake {
  const minute = payPerMinute(state);
  const most = minute > 0 ? minute * HOUSE.maxMinutes : Infinity;
  const paid = Math.max(0, Math.floor(Math.min(state.cash, most) * fraction));
  // (A familiar face tops it up once more.)
  return { paid, value: Math.floor(Math.max(paid, Math.floor(minute * HOUSE.minMinutes * fraction)) * faceMult(state, kind)) };
}

/** Take the stake up front. Returns false if the player can't cover it. */
export function placeStake(state: GameState, paid: number, kind: VisitorKind): boolean {
  if (!(paid >= GAMBLE.minStake) || paid > state.cash) return false;
  state.cash -= paid;
  noteDealt(state, kind);
  state.markChanged();
  return true;
}

/** Pay out a wager (what's riding on it × payout). Profit counts as earnings. */
export function payWager(state: GameState, stake: Stake, payout: number): number {
  const total = stake.value * payout;
  state.cash += total;
  const profit = total - stake.paid;
  if (profit > 0) {
    state.stats.runMoney += profit;
    state.stats.lifetimeMoney += profit;
  }
  state.events.emit('wagerPaid', { stake: stake.paid, paid: total });
  state.markChanged();
  return total;
}

// ───────────────────────── Cash Prize ─────────────────────────

/** Cash Prize wheel: each slice pays the stake × mult (×2.4 on average). */
export const PRIZE = {
  feeFraction: 0.25,
  wheel: [0.5, 3, 1, 2, 1, 8, 1.5, 2] as const,
};

/** The price of a bonus: a share of cash, and never more than
 *  HOUSE.feeMaxMinutes of the casino's pay. */
export function feeFor(state: GameState, fraction: number): number {
  const most = payPerMinute(state) * HOUSE.feeMaxMinutes;
  return Math.max(0, Math.floor(Math.min(state.cash * fraction, most > 0 ? most : Infinity)));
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
