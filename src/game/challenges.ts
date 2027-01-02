/**
 * Pit Boss Jobs ("challenges" in the code and in saves), reward boxes, the jackpot and Lucky Charms.
 *
 *   Hire the Pit Boss (6 tables) → click him → he offers 3 challenges (all
 *   the same difficulty, each on a table) → pick one and he walks to that
 *   table → hit the goal before time runs out → a reward box → open it (a
 *   spinning case strip) → a Lucky Charm, or (BOX.jackpotChance) the
 *   JACKPOT. Each charm lifts one poker hand or one suit on the table it is
 *   put on (luckyCharms.ts); LUCKY_SLOTS per table, in the Manage tab.
 *
 *   The jackpot builds once the Pit Boss is hired: every table adds
 *   JACKPOT_RATE (15%) of each shuffle's value on top of the payout. It is
 *   shown on the floor's top-left board; winning it pays it all out and
 *   resets it to zero. It is run money, so a cash-out resets it too.
 *
 * Charms are kept for good (a cash-out un-assigns them because the tables
 * go); the challenge in progress, the offer and the boxes are saved too.
 * DOM-free: the floor, the table view and the modals read this state.
 */
import type { GameState, TableState } from './state';
import { ACHIEVEMENTS } from './achievements';
import { baseIntervalMs } from './trials';
import { RARITY_ORDER, charmFit, charmsOn, loadTarget, rollTarget, type LuckyCharm, type Rarity } from './luckyCharms';
import { onJackpot } from './talentFx';

// ── Lucky Slots (the charms themselves are in luckyCharms.ts) ───────────
/** Charms each table holds before any Lucky Slot upgrades. */
export const LUCKY_SLOTS = 2;
/** Lucky Slot upgrades: +1 charm on one table each, up to this many per
 *  table. Bought per table (Dec 2026), so they go with the table at
 *  cash-out like Multi-Hand. */
export const LUCKY_SLOT_UPGRADES = 5;
/** Cash price of a table's next Lucky Slot (n extra slots it has so far).
 *  Was $500M × 4ⁿ when one purchase covered every table. */
export function luckySlotCost(n: number): number {
  return Math.round(100_000_000 * Math.pow(4, n));
}
/** Extra slots a table has: its own purchases plus any global Lucky Slots
 *  bought before they went per table (those were "kept for good"). */
export function luckyExtra(s: GameState, tableId: number): number {
  const t = s.tableById(tableId);
  return Math.max(0, Math.min(LUCKY_SLOT_UPGRADES, s.pit.slotsBought + (t?.luckySlots ?? 0)));
}
/** Charms a table can hold right now. */
export function luckySlots(s: GameState, tableId: number): number {
  return LUCKY_SLOTS + luckyExtra(s, tableId);
}

// ── Reward boxes + jackpot ───────────────────────────────────────────
/** One kind of box. Rolls the jackpot first, then a charm by weight. */
export const BOX = {
  label: 'Reward Box',
  color: '#f0c674',
  jackpotChance: 0.10,
  weights: { common: 30, uncommon: 35, rare: 22, epic: 10, legendary: 3 } as Record<Rarity, number>,
};
/** Share of every table's shuffle value that goes into the jackpot. */
export const JACKPOT_RATE = 0.15;
/** …30% once the Jackpot Baron achievement is earned. */
export const JACKPOT_RATE_BARON = 0.30;
export function jackpotRate(s: GameState): number {
  return (s.achievementTiers['jackpot_baron'] ?? 0) >= 1 ? JACKPOT_RATE_BARON : JACKPOT_RATE;
}

export type Prize = Rarity | 'jackpot';
/** Odds of each outcome in a box, as fractions (jackpot + charm rarities). */
export function prizeOdds(): Record<Prize, number> {
  const total = RARITY_ORDER.reduce((n, r) => n + BOX.weights[r], 0);
  const out = { jackpot: BOX.jackpotChance } as Record<Prize, number>;
  for (const r of RARITY_ORDER) out[r] = (1 - BOX.jackpotChance) * (BOX.weights[r] / total);
  return out;
}
export function rollRarity(rnd = Math.random): Rarity {
  const total = RARITY_ORDER.reduce((n, r) => n + BOX.weights[r], 0);
  let x = rnd() * total;
  for (const r of RARITY_ORDER) { x -= BOX.weights[r]; if (x < 0) return r; }
  return 'common';
}
export function rollPrize(rnd = Math.random): Prize {
  return rnd() < BOX.jackpotChance ? 'jackpot' : rollRarity(rnd);
}

// ── Challenges ───────────────────────────────────────────────────────────
export type ChallengeId = 'flush' | 'fullhouse' | 'quads' | 'straights' | 'trips' | 'cash' | 'chain';
type Metric = 'flush' | 'fullHouse' | 'four' | 'straight' | 'three' | 'cash' | 'chain';

interface ChallengeDef {
  id: ChallengeId;
  name: string;
  icon: string;
  metric: Metric;
  /** Hands of this kind found per deck shuffle (measured with the engine). */
  perDeck?: number;
  baseMs: number;
  /** What's being counted, for under the big number on his job board. */
  noun: string;
  /** Goal text, e.g. "Land 40 flushes". */
  goal: (n: string) => string;
  needs?: (s: GameState) => boolean;
}

export const CHALLENGES: Record<ChallengeId, ChallengeDef> = {
  flush:     { id: 'flush', name: 'Flush Frenzy', icon: '♦', noun: 'flushes', metric: 'flush', perDeck: 0.100, baseMs: 4 * 60_000, goal: (n) => `Land ${n} flushes` },
  fullhouse: { id: 'fullhouse', name: 'Full House Party', icon: '⌂', noun: 'full houses', metric: 'fullHouse', perDeck: 0.070, baseMs: 5 * 60_000, goal: (n) => `Land ${n} full houses` },
  quads:     { id: 'quads', name: 'Four Play', icon: '4', noun: 'four-of-a-kinds', metric: 'four', perDeck: 0.0109, baseMs: 6 * 60_000, goal: (n) => `Land ${n} four-of-a-kinds` },
  straights: { id: 'straights', name: 'Straight Shooter', icon: '⇒', noun: 'straights', metric: 'straight', perDeck: 0.186, baseMs: 4 * 60_000, goal: (n) => `Land ${n} straights` },
  trips:     { id: 'trips', name: 'Triple Threat', icon: '3', noun: 'three-of-a-kinds', metric: 'three', perDeck: 1.014, baseMs: 3 * 60_000, goal: (n) => `Land ${n} three-of-a-kinds` },
  cash:      { id: 'cash', name: 'Cash Sprint', icon: '$', noun: 'in cash', metric: 'cash', baseMs: 4 * 60_000, goal: (n) => `Earn ${n}` },
  chain:     { id: 'chain', name: 'Hot Hands', icon: '⚡', noun: 'shuffles in a row', metric: 'chain', baseMs: 2 * 60_000,
    goal: (n) => `Sit here and press SHUFFLE ${n} times without a 3-second break`, needs: (s) => s.shop.comboUnlocked },
};

/** Every challenge is the same difficulty: this share of what the table
 *  should land in the time (shuffle chain: a fixed length). */
export const DIFFICULTY = { factor: 0.75, time: 1.0, chain: 40 };

/** Gap between challenges (after a win, a loss or giving up): 10 minutes,
 *  1 minute shorter for each Job Master tier (5 at the best). */
export const CHALLENGE_COOLDOWN_MS = 10 * 60_000;
export const COOLDOWN_CUT_PER_TIER_MS = 60_000;
export function challengeCooldownMs(s: GameState): number {
  // (Counted here too, so the job that earns a tier already shortens the wait after it.)
  const earned = ACHIEVEMENTS.challenge_champion!.tiers.filter((n) => s.pit.completed >= n).length;
  return CHALLENGE_COOLDOWN_MS - COOLDOWN_CUT_PER_TIER_MS * Math.max(earned, s.achievementTiers['challenge_champion'] ?? 0);
}

export interface ChallengeOffer { defId: ChallengeId; tableId: number; target: number; durationMs: number }
export interface ActiveChallenge extends ChallengeOffer { progress: number; startedAt: number; endsAt: number }

export interface PitState {
  offer: ChallengeOffer[] | null;
  active: ActiveChallenge | null;
  cooldownUntil: number;
  completed: number;
  failed: number;
  /** Unopened reward boxes. */
  boxes: number;
  charms: LuckyCharm[];
  nextCharmId: number;
  /** The jackpot meter ($). */
  jackpot: number;
  /** Biggest jackpot ever won, and how many times (kept for good). */
  jackpotBest: number;
  jackpotWins: number;
  /** Highest the jackpot meter has ever reached (Jackpot Baron). */
  jackpotPeak: number;
  /** Lucky Slot upgrades bought in the Shop (kept for good). */
  slotsBought: number;
  /** Highest the meter reached this run (Jackpot Seed reads it at cash-out). */
  runPeak: number;
}
export function emptyPit(): PitState {
  return { offer: null, active: null, cooldownUntil: 0, completed: 0, failed: 0, boxes: 0, charms: [], nextCharmId: 1, jackpot: 0, jackpotBest: 0, jackpotWins: 0, jackpotPeak: 0, slotsBought: 0, runPeak: 0 };
}

/** Shuffles a second the player is likely to manage (auto, else clicking). */
function shufflesPerSec(s: GameState): number {
  if (s.shop.autoShuffleUnlocked && s.shop.autoShuffleEnabled) {
    return 1000 / baseIntervalMs(s);
  }
  return 1;
}

/** Round a goal to something that reads well (2 significant figures). */
function niceTarget(n: number): number {
  if (n < 20) return Math.max(1, Math.round(n));
  const p = Math.pow(10, Math.floor(Math.log10(n)) - 1);
  return Math.round(n / p) * p;
}

function makeOffer(s: GameState, def: ChallengeDef, table: TableState): ChallengeOffer {
  const T = DIFFICULTY;
  const durationMs = Math.round(def.baseMs * T.time / 10_000) * 10_000;
  const secs = durationMs / 1000;
  let target: number;
  if (def.metric === 'chain') target = T.chain;
  else if (def.metric === 'cash') {
    const perShuffle = table.lastShuffleGain > 0 ? table.lastShuffleGain : table.bestShuffleGain * 0.6;
    target = niceTarget(Math.max(100, perShuffle * shufflesPerSec(s) * secs * T.factor));
  } else {
    const expected = (def.perDeck ?? 0.1) * table.lines.length * shufflesPerSec(s) * secs;
    target = niceTarget(Math.max(3, expected * T.factor));
  }
  return { defId: def.id, tableId: table.id, target, durationMs };
}

/** Three fresh challenges: different kinds, same difficulty, different tables where possible. */
export function rollOffer(s: GameState, rnd = Math.random): ChallengeOffer[] {
  const defs = Object.values(CHALLENGES).filter((d) => !d.needs || d.needs(s));
  for (let i = defs.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [defs[i], defs[j]] = [defs[j]!, defs[i]!]; }
  const tables = s.tables.slice();
  for (let i = tables.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [tables[i], tables[j]] = [tables[j]!, tables[i]!]; }
  return [0, 1, 2].map((i) => makeOffer(s, defs[i % defs.length]!, tables[i % tables.length]!));
}

/** What clicking the Pit Boss shows right now. */
export function pitMode(s: GameState, now = Date.now()): 'active' | 'cooldown' | 'offer' {
  if (s.pit.active) return 'active';
  if (now < s.pit.cooldownUntil) return 'cooldown';
  return 'offer';
}

/** The current offer (rolled once and kept until one is picked). */
export function currentOffer(s: GameState): ChallengeOffer[] {
  const valid = s.pit.offer?.every((o) => !!s.tableById(o.tableId)) ? s.pit.offer : null;
  if (!valid) { s.pit.offer = rollOffer(s); s.markChanged(); }
  return s.pit.offer!;
}

export function startChallenge(s: GameState, idx: number, now = Date.now()): boolean {
  if (s.pit.active || now < s.pit.cooldownUntil) return false;
  const o = s.pit.offer?.[idx];
  if (!o || !s.tableById(o.tableId)) return false;
  s.pit.active = { ...o, progress: 0, startedAt: now, endsAt: now + o.durationMs };
  s.pit.offer = null;
  s.events.emit('challenge', { phase: 'start', defId: o.defId, tableId: o.tableId });
  s.events.emit('toast', { message: `🎯 ${CHALLENGES[o.defId].name.toUpperCase()} · TABLE ${o.tableId} · ${CHALLENGES[o.defId].goal(fmtGoal(o))}`, variant: 'info' });
  s.markChanged();
  return true;
}

/** He has walked over and you're with him: the clock starts now, not when you picked. */
export function restartClock(s: GameState, now = Date.now()): void {
  const a = s.pit.active;
  if (!a) return;
  a.startedAt = now;
  a.endsAt = now + a.durationMs;
  s.markChanged();
}

export function giveUpChallenge(s: GameState, now = Date.now()): void {
  const a = s.pit.active;
  if (!a) return;
  s.pit.active = null;
  s.pit.failed += 1;
  s.pit.cooldownUntil = now + challengeCooldownMs(s);
  s.events.emit('challenge', { phase: 'fail', defId: a.defId, tableId: a.tableId, quit: true });
  s.markChanged();
}

function complete(s: GameState, now: number): void {
  const a = s.pit.active!;
  s.pit.active = null;
  s.pit.completed += 1;
  s.pit.cooldownUntil = now + challengeCooldownMs(s);
  s.pit.boxes += 1;
  s.events.emit('toast', { message: '🎯 PIT BOSS JOB DONE · REWARD BOX EARNED', variant: 'success' });
  s.events.emit('challenge', { phase: 'complete', defId: a.defId, tableId: a.tableId });
  s.events.emit('purchase', { kind: 'challenge', cost: 0 });
  s.markChanged();
}

/** Expire a challenge whose time ran out (also catches time spent away). */
export function tickChallenges(s: GameState, now = Date.now()): void {
  const a = s.pit.active;
  if (!a) return;
  if (!s.tableById(a.tableId)) { s.pit.active = null; s.markChanged(); return; }
  if (now >= a.endsAt) {
    s.pit.active = null;
    s.pit.failed += 1;
    s.pit.cooldownUntil = now + challengeCooldownMs(s);
    s.events.emit('toast', { message: `🎯 TIME'S UP · ${CHALLENGES[a.defId].name} ${fmtGoal(a, a.progress)} / ${fmtGoal(a)}`, variant: 'warn' });
    s.events.emit('challenge', { phase: 'fail', defId: a.defId, tableId: a.tableId });
    s.markChanged();
  }
}

// ── Engine hooks (called by ShuffleEngine for each table) ────────────────
export interface ChallengeSnap { flush: number; fullHouse: number; four: number; straight: number; three: number }
function counts(s: GameState): ChallengeSnap {
  const st = s.stats;
  return {
    flush: st.flushesBySuit.Spades + st.flushesBySuit.Hearts + st.flushesBySuit.Diamonds + st.flushesBySuit.Clubs,
    fullHouse: st.fullHousesFound,
    four: st.fourOfAKindsFound,
    straight: st.straightsFound,
    three: st.threeOfAKindsFound,
  };
}
/** Before a table shuffles: snapshot, only if it holds the live challenge. */
export function challengeBefore(s: GameState, tableId: number): ChallengeSnap | null {
  const a = s.pit.active;
  return a && a.tableId === tableId && Date.now() < a.endsAt ? counts(s) : null;
}
/** After it shuffled: credit what that table landed. */
export function challengeAfter(s: GameState, tableId: number, before: ChallengeSnap | null, tableGain: number, manual: boolean): void {
  const a = s.pit.active;
  if (!before || !a || a.tableId !== tableId) return;
  const m = CHALLENGES[a.defId].metric;
  if (m === 'cash') a.progress += tableGain;
  else if (m === 'chain') {
    if (manual && s.floorOpenTableId === tableId) a.progress = s.combo.streak <= 1 ? 1 : a.progress + 1;
  } else {
    const now = counts(s);
    a.progress += Math.max(0, now[m] - before[m]);
  }
  if (a.progress >= a.target) complete(s, Date.now());
}

// ── Boxes + charms + jackpot ─────────────────────────────────────────
/** A table's shuffle paid `gain`: a share of it goes into the jackpot. */
export function feedJackpot(s: GameState, gain: number): void {
  if (s.staff.pit && gain > 0) {
    s.pit.jackpot += gain * jackpotRate(s);
    if (s.pit.jackpot > s.pit.jackpotPeak) s.pit.jackpotPeak = s.pit.jackpot;
    if (s.pit.jackpot > s.pit.runPeak) s.pit.runPeak = s.pit.jackpot;
  }
}

export type BoxResult = { kind: 'charm'; charm: LuckyCharm } | { kind: 'jackpot'; amount: number };

/** Open one box. Returns the charm won, or the jackpot paid out. */
export function openBox(s: GameState, rnd = Math.random): BoxResult | null {
  if (s.pit.boxes <= 0) return null;
  s.pit.boxes -= 1;
  const prize = rollPrize(rnd);
  if (prize === 'jackpot') {
    const amount = Math.floor(s.pit.jackpot);
    s.pit.jackpot = 0;
    s.cash += amount;
    s.stats.runMoney += amount;
    s.stats.lifetimeMoney += amount;
    s.pit.jackpotWins += 1;
    s.pit.jackpotBest = Math.max(s.pit.jackpotBest, amount);
    onJackpot(s);
    s.events.emit('purchase', { kind: 'jackpot', cost: 0 });
    s.markChanged();
    return { kind: 'jackpot', amount };
  }
  const charm: LuckyCharm = { id: s.pit.nextCharmId++, rarity: prize, target: rollTarget(rnd), tableId: null, at: Date.now() };
  s.pit.charms.push(charm);
  s.events.emit('purchase', { kind: 'box', cost: 0 });
  s.markChanged();
  return { kind: 'charm', charm };
}

export function assignCharm(s: GameState, charmId: number, tableId: number | null): boolean {
  const c = s.pit.charms.find((x) => x.id === charmId);
  if (!c) return false;
  if (tableId !== null) {
    if (!s.tableById(tableId)) return false;
    if (c.tableId !== tableId && charmsOn(s, tableId).length >= luckySlots(s, tableId)) return false;
  }
  c.tableId = tableId;
  s.markChanged();
  return true;
}

/** Fill empty slots with free charms, best earner first: each charm goes to
 *  the table where it adds the most money. `only` places just that charm.
 *  Returns where each one went. */
export function autoPlaceCharms(s: GameState, only?: LuckyCharm): { charm: LuckyCharm; tableId: number }[] {
  const free = (only ? [only] : s.pit.charms).filter((c) => c.tableId === null);
  const open = new Map(s.tables.map((t) => [t.id, luckySlots(s, t.id) - charmsOn(s, t.id).length]));
  const options = free.flatMap((charm) => s.tables.map((t) => ({ charm, tableId: t.id, worth: Math.max(1, t.bestShuffleGain) * charmFit(s, charm, t) })))
    .sort((a, b) => b.worth - a.worth);
  const placed: { charm: LuckyCharm; tableId: number }[] = [];
  for (const { charm, tableId } of options) {
    const left = open.get(tableId) ?? 0;
    if (charm.tableId !== null || left <= 0) continue;
    if (!assignCharm(s, charm.id, tableId)) continue;
    open.set(tableId, left - 1);
    placed.push({ charm, tableId });
  }
  return placed;
}

/** Goal / progress number for display. */
export function fmtGoal(o: ChallengeOffer, n = o.target): string {
  if (CHALLENGES[o.defId].metric === 'cash') {
    const a = Math.abs(n);
    const f = (v: number, u: string): string => `$${v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)}${u}`;
    return a >= 1e12 ? f(n / 1e12, 'T') : a >= 1e9 ? f(n / 1e9, 'B') : a >= 1e6 ? f(n / 1e6, 'M') : a >= 1e3 ? f(n / 1e3, 'K') : `$${Math.floor(n)}`;
  }
  return Math.floor(n).toLocaleString('en-US');
}
export function goalText(o: ChallengeOffer): string {
  return CHALLENGES[o.defId].goal(fmtGoal(o));
}

/** Validate a saved PitState. */
export function loadPit(raw: unknown): PitState {
  const p = emptyPit();
  if (!raw || typeof raw !== 'object') return p;
  const r = raw as Partial<PitState>;
  const isOffer = (o: unknown): o is ChallengeOffer => !!o && typeof o === 'object'
    && (o as ChallengeOffer).defId in CHALLENGES
    && Number.isFinite((o as ChallengeOffer).tableId) && Number.isFinite((o as ChallengeOffer).target) && Number.isFinite((o as ChallengeOffer).durationMs);
  if (Array.isArray(r.offer) && r.offer.length === 3 && r.offer.every(isOffer)) p.offer = r.offer;
  if (r.active && isOffer(r.active) && Number.isFinite(r.active.endsAt)) {
    p.active = { ...r.active, progress: Number(r.active.progress) || 0, startedAt: Number(r.active.startedAt) || 0 };
  }
  p.cooldownUntil = Number(r.cooldownUntil) || 0;
  p.completed = Math.max(0, Number(r.completed) || 0);
  p.failed = Math.max(0, Number(r.failed) || 0);
  // Older saves kept a list of Bronze / Silver / Gold boxes: each is one box now.
  const rb = (r as { boxes?: unknown }).boxes;
  p.boxes = Array.isArray(rb) ? rb.length : Math.max(0, Math.floor(Number(rb) || 0));
  p.jackpot = Math.max(0, Number(r.jackpot) || 0);
  p.jackpotBest = Math.max(0, Number(r.jackpotBest) || 0);
  p.jackpotWins = Math.max(0, Math.floor(Number(r.jackpotWins) || 0));
  p.jackpotPeak = Math.max(p.jackpot, Number(r.jackpotPeak) || 0);
  p.runPeak = Math.max(p.jackpot, Number((r as { runPeak?: unknown }).runPeak) || 0);
  p.slotsBought = Math.max(0, Math.min(LUCKY_SLOT_UPGRADES, Math.floor(Number(r.slotsBought) || 0)));
  if (Array.isArray(r.charms)) {
    p.charms = r.charms.filter((c): c is LuckyCharm => !!c && typeof c === 'object'
      && Number.isFinite(c.id) && RARITY_ORDER.includes(c.rarity))
      .map((c) => ({ id: c.id, rarity: c.rarity, target: loadTarget(c.target), tableId: Number.isFinite(c.tableId as number) ? c.tableId : null, at: Number(c.at) || 0 }));
  }
  p.nextCharmId = Math.max(Number(r.nextCharmId) || 1, ...p.charms.map((c) => c.id + 1), 1);
  return p;
}
