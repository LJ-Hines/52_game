/**
 * Bonus Runs, the swap: opens the bonus casino, keeps the real one going
 * behind it, and brings the player home again.
 *
 * The whole UI is built on one GameState object, so that object becomes the
 * bonus casino. The real casino moves into a second GameState (`state.home`)
 * with an engine and achievements of its own, and is caught up every few
 * seconds by the same rules as time away: shuffles, cash and automation that
 * works while away. On top of that its hands found keep counting, so every
 * achievement can still finish, and its Hands book keeps filling. A round that
 * ends meanwhile counts, but its party and the cash-out wait until the player
 * is home. Missions, the WANTED board, Hand Upgrades and tips wait too.
 *
 * Saves hold the real casino, with the bonus one inside (GameState.saveJSON),
 * so nothing that goes wrong in a bonus run can reach it.
 */
import { AchievementEngine } from './achievementEngine';
import {
  GOALS, HEAD_STARTS, BOOST, OFFER_KEEP_MS, REWARD, bonusStartHands, boostOn, dealOffer, goalProgress, recordRun, validPicks,
  type BonusCounts, type BonusPicks, type BonusRun, type NewBest,
} from './bonusRun';
import { collectionSize } from './dailyHands';
import { allHandTypeCodes } from './handCollection';
import { TALENTS_2027 } from './angelPrestige';
import { TIP_JAR } from './floorManager';
import { INTRO_IDS } from './intros';
import { rollTarget, type LuckyCharm } from './luckyCharms';
import { resetPay } from './offers';
import { awayBuyer } from './prestigePerks';
import { emptyPush } from './dailyPush';
import { Purchases } from './purchase';
import { ShuffleEngine } from './shuffle';
import { GameState, makeTable, type StateSnapshot, type Stats } from './state';
import { activeTrial } from './trials';
import { addShuffles, emptyArchive } from './uniqueShuffle';
import { bookDraws, countHands, fillBook } from './unseenHands';
import { noteAwayCash } from './bounties';
import type { Suit } from '../core/types';

/** How often the real casino is caught up during a run. */
const HOME_STEP_MS = 5_000;
const HOME_SAMPLE_DECKS = 20;

const copy = (snap: StateSnapshot): StateSnapshot => JSON.parse(JSON.stringify(snap)) as StateSnapshot;

// ── The bonus casino ─────────────────────────────────────────────────────

/** Turn a copy of the real casino into a fresh one, as after a cash-out. */
function makeFresh(s: GameState): void {
  for (const id of HEAD_STARTS) delete s.angel.levels[id];
  // Goals were sized before the January 2027 talents, so those rest too.
  for (const id of Object.keys(s.angel.levels)) if (TALENTS_2027.has(id)) delete s.angel.levels[id];
  s.angel.angelsBanked = 0;
  s.house.active = s.house.next = null;
  s.resetRun();
  // Everything that belongs to the real casino stays there.
  Object.assign(s.pit, { charms: [], boxes: 0, offer: null, active: null, jackpot: 0, runPeak: 0 });
  s.offers = { boost: null, fortune: null, invest: null };
  s.rush.meterMs = 0;
  s.rush.startedAt = s.rush.until = 0;
  s.challengesOpen = false;
  s.wanted = null;
  s.push = emptyPush();
  s.missionsUnlocked = false;
  s.collectionPartyDue = false;
  s.visitorIntroDone = true;
  s.fmLessons = { hot: true, popularity: true, visitors: true };
  s.introsSeen = [...INTRO_IDS];
  s.rareHands = [];
  s.shuffleArchive = emptyArchive();
}

/** What the player's fresh casino pays a deck: goals are sized by it. */
export function bonusPower(state: GameState): number {
  const s = new GameState();
  s.loadFromJSON(copy((state.home ?? state).toJSON()));
  makeFresh(s);
  return new ShuffleEngine(s).plainDeckPay();
}

const COUNTS = ['totalPairs', 'twoPairsFound', 'straightsFound', 'royalFlushesFound', 'straightFlushesFound', 'fourOfAKindsFound', 'fullHousesFound', 'threeOfAKindsFound'] as const satisfies readonly (keyof Stats)[];
const SUITS: readonly Suit[] = ['Spades', 'Hearts', 'Diamonds', 'Clubs'];
function countsOf(s: GameState): BonusCounts {
  const out: BonusCounts = { totalShuffles: s.stats.totalShuffles };
  for (const k of COUNTS) out[k] = s.stats[k];
  for (const x of SUITS) out[`flush_${x}`] = s.stats.flushesBySuit[x];
  return out;
}

const tiersOf = (s: GameState): number => Object.values(s.achievementTiers).reduce((a, b) => a + b, 0);

/** Why a run can't start right now, or null. */
export function bonusBlocked(s: GameState): string | null {
  if (!s.bonus.open) return 'Locked';
  if (s.bonusRun) return 'A bonus run is under way';
  if (activeTrial(s)) return 'Finish your challenge first';
  return null;
}

/** The cards on the table, dealt the first time they're looked at. */
export function currentOffer(s: GameState): NonNullable<GameState['bonus']['offer']> {
  return (s.bonus.offer ??= dealOffer());
}

// ── The real casino, in the background ───────────────────────────────────

interface Home {
  state: GameState;
  engine: ShuffleEngine;
  purchases: Purchases;
  achievements: AchievementEngine;
  carry: { ms: number };
  hands: Record<string, number>;
  waitMs: number;
  /** Fives dealt but not in the Hands book yet: a few are put in each second. */
  draws: number;
}
let home: Home | null = null;

/** The game was off screen for a moment too short to count as time away. */
export function homeWaited(ms: number): void { if (home) home.waitMs += ms; }
/** Its engine, for time away with the game closed or hidden. */
export const homeParts = (): Pick<Home, 'state' | 'engine' | 'purchases' | 'achievements'> | null => home;

function openHome(state: GameState, snap: StateSnapshot): void {
  const real = new GameState();
  real.loadFromJSON(snap);
  // One player: a new name typed in Stats reaches both.
  state.profile = real.profile;
  // The point is that it keeps dealing.
  if (real.shop.autoShuffleUnlocked) real.shop.autoShuffleEnabled = true;
  const achievements = new AchievementEngine(real);
  real.events.on('change', () => achievements.checkAll());
  home = {
    state: real, engine: new ShuffleEngine(real), purchases: new Purchases(real), achievements, carry: { ms: 0 }, hands: {}, waitMs: 0, draws: 0,
  };
  state.home = real;
  allHandTypeCodes(); // built once, here rather than in the middle of play
}

/** Least a second's share of the book, so what's waiting never piles up. */
const BOOK_STEP = 20_000;

function drawSome(h: Home, most: number): void {
  const n = Math.min(Math.floor(h.draws), Math.ceil(most));
  h.draws -= n;
  fillBook(h.state, n);
}

/** Let the real casino deal for `ms`. */
function runHome(h: Home, ms: number): void {
  const { state, engine, purchases } = h;
  const out = engine.catchUpOffline(ms, Infinity, awayBuyer(state, purchases), { sampleDecks: HOME_SAMPLE_DECKS, steps: 1, carry: h.carry, noHands: true, here: true });
  if (!out.simulated) return;
  countHands(state, out.simulated, h.hands);
  h.draws += bookDraws(state, out.simulated);
  state.markChanged();
}

// ── Starting, ticking, going home ────────────────────────────────────────

/** Turn `state` into the bonus casino, under its terms. (On its own for scripts/sim-bonus.ts.) */
export function openBonusCasino(state: GameState, picks: BonusPicks, target: number): void {
  const { size, minutes } = GOALS[picks.goal];
  const run: BonusRun = {
    ...picks, target, size, limitMs: minutes === null ? null : minutes * 60_000,
    playedMs: 0, best: 0, royals: [], done: null, from: {},
    home: { cash: state.cash, earned: state.stats.lifetimeMoney, shuffles: state.stats.totalShuffles, tiers: tiersOf(state), hands: collectionSize(state) },
  };
  state.bonusRun = run;
  makeFresh(state);
  state.shop.tipJarTier = TIP_JAR.bonusLevel;
  if (boostOn(state, 'four_tables')) {
    for (let n = 2; n <= Math.min(BOOST.tables, state.tableCap); n++) {
      const t = makeTable(n, n - 1);
      t.multiHand = Math.max(t.multiHand, bonusStartHands(state));
      state.fillStartingDecks(t);
      state.tables.push(t);
    }
  }
  if (boostOn(state, 'wound_up')) {
    state.shop.autoShuffleUnlocked = state.shop.autoShuffleEnabled = true;
    state.shop.autoShuffleSpeedTier = BOOST.speed;
  }
  run.from = countsOf(state);
}

/** Open the bonus casino. `target` is what the goal card said. */
export function startBonusRun(state: GameState, picks: BonusPicks, target: number): boolean {
  if (bonusBlocked(state) || !validPicks(currentOffer(state), picks, state.bonus)) return false;
  const snap = copy(state.toJSON());
  openHome(state, copy(snap));
  state.loadFromJSON(snap);
  state.profile = state.home!.profile;
  openBonusCasino(state, picks, target);
  settleScreen(state);
  state.events.emit('bonusRun', { phase: 'start' });
  state.markChanged();
  return true;
}

/** Nobody walks from one casino into the other. */
function settleScreen(state: GameState): void {
  state.visitor = null;
  state.hotCall = null;
  state.history = [];
  state.autoShuffleAccumulatorMs = 0;
  state.currentView = 'game';
  state.floorOpenTableId = null;
  resetPay();
}

/** After a reload: the save was read as the real casino. Open the bonus one again. */
export function resumeBonusRun(state: GameState): boolean {
  const parked = state.parkedBonus;
  if (!parked || state.home) return false;
  state.parkedBonus = null;
  if (!parked.bonusRun) return false;
  const real = copy(state.toJSON());
  state.loadFromJSON(parked);
  if (!state.bonusRun) { state.loadFromJSON(real); return false; }
  openHome(state, real);
  settleScreen(state);
  return true;
}

/** Call about once a second while the game is on screen. */
export function tickBonusRun(state: GameState, ms: number): void {
  if (!state.bonusRun && state.bonus.doubleMs > 0) {
    state.bonus.doubleMs = Math.max(0, state.bonus.doubleMs - ms);
    state.markChanged();
    return;
  }
  const r = state.bonusRun;
  if (!r || !home) return;
  home.waitMs += ms;
  if (home.waitMs >= HOME_STEP_MS) {
    runHome(home, home.waitMs);
    home.waitMs = 0;
  }
  drawSome(home, Math.max(BOOK_STEP, home.draws / 4));
  if (r.done) return;
  r.playedMs += ms;
  const have = goalProgress(state);
  if (r.goal !== 'royals' && r.goal !== 'big_one') r.best = Math.max(r.best, have);
  if (have >= r.target) finish(state, 'won');
  else if (r.limitMs !== null && r.playedMs >= r.limitMs) finish(state, 'lost');
  else state.markChanged();
}

function finish(state: GameState, how: NonNullable<BonusRun['done']>): void {
  state.bonusRun!.done = how;
  state.events.emit('bonusRun', { phase: 'over' });
  state.markChanged();
}
export function quitBonusRun(state: GameState): void {
  if (state.bonusRun && !state.bonusRun.done) finish(state, 'quit');
}

/** What the reward came to, for the welcome home. */
export interface HomeComing {
  won: boolean;
  /** What the real casino made meanwhile. */
  earned: number;
  shuffles: number;
  tiers: number;
  /** New hands in its Hands book. */
  hands: number;
  charm: LuckyCharm | null;
  cash: number;
  /** The fastest win at its goal so far. */
  best: NewBest | null;
}

/** What the real casino has done since the run began. */
export function homeNews(state: GameState): { earned: number; shuffles: number; tiers: number; hands: number } {
  const real = state.home, r = state.bonusRun;
  if (!real || !r) return { earned: 0, shuffles: 0, tiers: 0, hands: 0 };
  return {
    earned: Math.max(0, real.stats.lifetimeMoney - r.home.earned),
    shuffles: Math.max(0, real.stats.totalShuffles - r.home.shuffles),
    tiers: Math.max(0, tiersOf(real) - r.home.tiers),
    hands: Math.max(0, collectionSize(real) - r.home.hands),
  };
}

/** Clocks of deals running in the real casino stood still during the run. */
function thaw(snap: StateSnapshot, ms: number): void {
  const later = (o: unknown, ...keys: string[]): void => {
    if (!o || typeof o !== 'object') return;
    const x = o as Record<string, unknown>;
    for (const k of keys) if (typeof x[k] === 'number' && (x[k] as number) > 0) x[k] = (x[k] as number) + ms;
  };
  const offers = snap.offers as { boost?: unknown; fortune?: unknown } | undefined;
  later(offers?.boost, 'startedAt', 'until');
  later(offers?.fortune, 'startedAt', 'until');
  later(snap.rush, 'startedAt', 'until');
  later((snap.pit as { active?: unknown } | undefined)?.active, 'startedAt', 'endsAt');
}

/** Leave the bonus casino for the real one, with the reward if it was won. */
export function goHome(state: GameState): HomeComing | null {
  const r = state.bonusRun;
  if (!r || !home) return null;
  if (home.waitMs > 0) runHome(home, home.waitMs);
  drawSome(home, home.draws);
  const news = homeNews(state);
  const real = home.state;

  // What was dealt in there was dealt by the player: it joins their totals.
  const now = countsOf(state);
  const gained = (key: string): number => Math.max(0, (now[key] ?? 0) - (r.from[key] ?? 0));
  for (const k of COUNTS) real.stats[k] += gained(k);
  for (const x of SUITS) real.stats.flushesBySuit[x] += gained(`flush_${x}`);
  const decks = gained('totalShuffles');
  real.stats.totalShuffles += decks;
  addShuffles(real.shuffleArchive, decks);

  const snap = copy(real.toJSON());
  thaw(snap, r.playedMs);
  const bestChain = Math.max(real.combo.bestChain, state.combo.bestChain);
  const bestHold = Math.max(real.combo.bestHold, state.combo.bestHold);
  home = null;
  state.home = null;
  state.bonusRun = null;
  state.loadFromJSON(snap);
  state.combo.bestChain = bestChain;
  state.combo.bestHold = bestHold;
  settleScreen(state);

  const won = r.done === 'won';
  const out: HomeComing = { won, ...news, charm: null, cash: 0, best: null };
  if (won || r.playedMs >= OFFER_KEEP_MS) {
    out.best = recordRun(state.bonus, r);
    state.bonus.offer = null;
  }
  if (won) payReward(state, r, out);
  state.events.emit('bonusRun', { phase: 'home' });
  state.markChanged();
  return out;
}

function payReward(s: GameState, r: BonusRun, out: HomeComing): void {
  const z = r.size;
  switch (r.reward) {
    case 'charm':
      out.charm = { id: s.pit.nextCharmId++, rarity: REWARD.charm[z], target: rollTarget(), tableId: null, at: Date.now() };
      s.pit.charms.push(out.charm);
      break;
    case 'double': s.bonus.doubleMs += REWARD.doubleMin[z] * 60_000; break;
    case 'cash': {
      out.cash = Math.floor(new ShuffleEngine(s).autoPayPerMinute() * REWARD.cashMin[z]);
      s.cash += out.cash;
      s.stats.runMoney += out.cash;
      s.stats.lifetimeMoney += out.cash;
      // (Big Earner is for what the tables make.)
      noteAwayCash(s, out.cash);
      break;
    }
    case 'boxes': s.pit.boxes += REWARD.boxes[z]; break;
    case 'pay': s.bonus.pay = Math.min(REWARD.payMax, s.bonus.pay + REWARD.pay[z]); break;
    case 'rush':
      s.rush.startedAt = Date.now();
      s.rush.until = s.rush.startedAt + REWARD.rushMin[z] * 60_000;
      s.events.emit('rushHour', { phase: 'start' });
      break;
    case 'platinum':
      s.angel.angelsBanked += REWARD.platinum[z];
      s.angel.angelsLifetime += REWARD.platinum[z];
      break;
  }
}
