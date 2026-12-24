/**
 * Campaign simulator — first launch to "everything unlocked": plays run
 * after run with the real engine (eager bot from sim-economy), hires staff
 * as they become available, cashes out on a policy once every hand has been
 * found that run, and spends platinum on
 * a priority list until every platinum upgrade is maxed. Also estimates
 * when each lap of the Hands collection ends, counting only on-screen
 * play (offline time doesn't add hands).
 *
 * TABLES=n also waits for n tables (or all the floor holds) before cashing out (UNTIL_CM=1: only until
 * the first Casino Manager is hired); CM_AT=n hires him at n tables.
 * LOG=1 prints what each run has done at the end of every round.
 *
 *   npx tsx scripts/sim-campaign.ts [rounds=2] [maxRuns=80] [upgradeBase=5e9 …]
 */
import './sim-shim';
import { readFileSync, writeFileSync } from 'node:fs';
import { GameState, DOUBLER_PREFERENCE, type TableDoubler } from '../src/game/state';
import { ShuffleEngine, FLOOR_SAMPLE_THRESHOLD, FLOOR_SAMPLE_DECKS } from '../src/game/shuffle';
import { Purchases } from '../src/game/purchase';
import { AchievementEngine } from '../src/game/achievementEngine';
import { computeAutoInterval } from '../src/game/economy';
import { TABLE_DECK_COUNT, TABLE_TUNING, tableUpgradeCost } from '../src/game/tables';
import { CASINO_BONUSES, CASINO_BONUS_IDS, type CasinoBonusType } from '../src/game/casinos';
import { BOOST_HANDS, boostShare } from '../src/game/boosts';
import { MASTERY_MAX, finishLap, masterHand, masteryOf, masteryPicks } from '../src/game/laps';
import { addPayPoint, paySteps, setPayCut } from '../src/game/payTables';
import { ANGEL_UPGRADES, tableUpgradesOpen } from '../src/game/angelPrestige';
import { STAFF_ROLES, openRole, hireStaff } from '../src/game/visitors';
import { tickBounties } from '../src/game/bounties';
import { collectTips, tipsFull } from '../src/game/floorManager';
import { HAND_TOTALS, TRACKED_HANDS } from '../src/game/handCollection';
import { computeAngelEffects } from '../src/game/angelPrestige';

const CHIPS_TARGET = Number(process.argv[2] ?? 2) || 2;
const MAX_RUNS = Number(process.argv[3] ?? 80) || 80;
/** Give up waiting for the target chip if it's this far off at current income. */
const MAX_WAIT_S = 0;
const CLICKS_PER_SEC = 0.7;
const REAL_TICKS = 4;

// PRIORITY=a:2,b puts those talents first (`:2` = only up to level 2).
const PRIORITY = [
  ...(process.env.PRIORITY ?? '').split(',').filter(Boolean),
  'more_tables', 'table_upgrades', 'house_edge', 'seed_money', 'head_start', 'table_deeds', 'marketing', 'operations', 'velocity', 'staff_contracts',
  'auto_decks:1', 'keep_table', 'auto_tables:1', 'auto_shop:1', 'auto_upgrades:1', 'auto_tips', 'auto_pit', 'combo_unlock', 'combo_amp', 'jackpot_seed', 'hot_streak', 'charm_forge', 'hand_memory',
  // Level 2 buys while away, which this bot never is.
  'auto_decks', 'auto_tables', 'auto_shop', 'auto_upgrades',
];

const fmtT = (s: number): string => s < 5400 ? `${(s / 60).toFixed(0)}m` : `${(s / 3600).toFixed(1)}h`;
const fmt = (n: number): string => n >= 1e12 ? `$${(n / 1e12).toFixed(1)}T` : n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n)}`;

type Eng = { shuffleAll(o: object): void; _snap(): Record<string, number>; _applyScaled(a: object, b: object, h: object, x: number): void; hitTallies: object[] };

const st = new GameState();
const eng = new ShuffleEngine(st) as unknown as Eng;
const pur = new Purchases(st);
const ach = new AchievementEngine(st);
ach.silent = true;

let t = 0, carry = 0, rate = 1;
let runStart = 0, royalsFrom = 0;
// Hands collection estimate: windows seen while on screen.
let windowsSeen = 0;
const N_ALL = 2_598_960;
const N_TRACKED = TRACKED_HANDS.reduce((n, h) => n + HAND_TOTALS[h], 0);
/** Sim time each collection lap ended. LAPS=n counts only the first n for
 *  rewards (1 = cashing out but nothing after). */
const lapEnds: number[] = [];
const REWARDED_LAPS = Number(process.env.LAPS ?? Infinity);
/** A lap ends: master the best-paying hand left, and put each table's points
 *  on Pairs, with every other hand cut to pay for more. */
function endLap(): void {
  lapEnds.push(t);
  windowsSeen = 0;
  runLog.hands ??= t;
  if (process.env.LOG) console.log(`     round at ${fmtT(t - runStart)}: ${st.stats.royalFlushesFound - royalsFrom} royals · earned ${st.stats.runMoney.toExponential(1)} · top table level ${1 + Math.max(...st.tables.map((x) => x.charms.length))}`);
  if (st.collectionLaps >= REWARDED_LAPS) { st.runRounds++; return; }
  finishLap(st);
  while (masteryPicks(st) > 0) masterHand(st, BOOST_HANDS.find((x) => masteryOf(st, x) < MASTERY_MAX)!);
  tunePayTables();
}
function tunePayTables(): void {
  if (!st.payTablesOpen) return;
  for (const tb of st.tables) {
    for (const x of BOOST_HANDS.slice(1)) if (paySteps(st, tb.id, x) === 0) setPayCut(st, tb.id, x, true);
    while (addPayPoint(st, tb.id, 'One Pair').ok) { /* until it's full */ }
  }
}

const sps = (): number => st.shop.autoShuffleUnlocked && st.shop.autoShuffleEnabled
  ? 1000 / computeAutoInterval(st.shop.autoShuffleSpeedTier, st.angel.levels['velocity'] ?? 0) : CLICKS_PER_SEC;
/** Decks whose hands reach the collection each tick (rest are sampled). */
function ingestedDecks(): number {
  const total = st.totalLines();
  if (total <= FLOOR_SAMPLE_THRESHOLD) return total;
  return st.tables.reduce((n, tb) => n + (tb.id === st.activeTableId ? tb.lines.length : Math.min(tb.lines.length, FLOOR_SAMPLE_DECKS)), 0);
}

function step(dt: number): void {
  const want = dt * sps() + carry;
  const ticks = Math.floor(want);
  carry = want - ticks;
  t += dt;
  windowsSeen += ticks * ingestedDecks() * 48;
  // Expected hands still missing ≈ n·e^(−W/N); done when under half a hand.
  if (N_TRACKED * Math.exp(-windowsSeen / N_ALL) < 0.5) endLap();
  if (ticks <= 0) return;
  const real = Math.min(ticks, REAL_TICKS);
  const cash0 = st.cash;
  const before = eng._snap();
  const tally = {};
  eng.hitTallies.push(tally);
  for (let i = 0; i < real; i++) eng.shuffleAll({ silent: true, manual: false });
  eng.hitTallies.pop();
  if (ticks > real) eng._applyScaled(before, eng._snap(), tally, (ticks - real) / real);
  rate = Math.max(1e-9, (st.cash - cash0) / dt);
  ach.checkAll();
  tickBounties(st);
  // Staff join as soon as they can; full tip jars get emptied.
  for (let r = openRole(st); r; r = openRole(st)) { hireStaff(st, r); if (r === 'casino') tunePayTables(); }
  if (st.staff.floor) for (const tb of st.tables) if (tipsFull(tb, st)) collectTips(st, tb.id);
}

/** The ×2 the bot buys for a table: the first one unlocked of Full House,
 *  Flush, Straight (one per table). */
function pickDoubler(tableId: number): TableDoubler | null {
  return DOUBLER_PREFERENCE.find((d) => !pur.canBuyDoubler(d, tableId).locked) ?? null;
}
function chooseDeckTable(): void {
  const open = st.tables.filter((x) => x.lines.length < Math.min(st.maxLines + 1, TABLE_DECK_COUNT));
  if (!open.length) return;
  open.sort((a, b) => pur.deckCost(a.id) - pur.deckCost(b.id) || a.id - b.id);
  if (st.activeTableId !== open[0]!.id) pur.selectTable(open[0]!.id);
}
/** NOUP=1 plays without upgrading tables, to compare. */
const canUpgrade = (): boolean => tableUpgradesOpen(st.angel.levels) && !process.env.NOUP;
/** When this run found every hand and how many tables it had then, its first full table, first upgrade (sim time) and upgrade count. */
let runLog: { hands?: number; tables?: number; full?: number; up?: number; upgrades: number } = { upgrades: 0 };

/** The table type worth the most on a table, from what its hands pay now. */
function bestType(idx: number): CasinoBonusType {
  const tb = st.tables[idx]!;
  const e = eng as unknown as { _detectOptions(c: unknown, t: unknown, combo: number): object; _tickContext(): unknown };
  const opts = e._detectOptions(e._tickContext(), tb, 1);
  const gain: Partial<Record<CasinoBonusType, number>> = {};
  const deck = tb.lines[0]!.deck;
  for (let i = 0; i < 1500; i++) {
    deck.shuffle();
    for (const hd of st.handDetector.detect(deck.cards, opts).hands) {
      const cards = deck.cards.slice(hd.start, hd.start + hd.cardCount);
      for (const id of CASINO_BONUS_IDS) gain[id] = (gain[id] ?? 0) + hd.score * CASINO_BONUSES[id].value * boostShare(CASINO_BONUSES[id].target, hd.type, cards);
    }
  }
  return CASINO_BONUS_IDS.reduce((a, b) => (gain[b] ?? 0) > (gain[a] ?? 0) ? b : a);
}
function wanted(): { cost: number; what: string; buy: () => boolean }[] {
  const out: { cost: number; what: string; buy: () => boolean }[] = [];
  const add = (c: { ok: boolean; cost: number }, what: string, buy: () => boolean) => { if (c.ok) out.push({ cost: c.cost, what, buy }); };
  chooseDeckTable();
  add(pur.canBuyLine(), 'deck', () => pur.buyLine());
  for (const tb of st.tables) add(pur.canBuyMultiHand(tb.id), 'mh', () => pur.buyMultiHand(tb.id));
  add(pur.canBuyAutoShuffle(), 'auto', () => pur.buyAutoShuffle());
  add(pur.canBuySpeed(), 'speed', () => pur.buySpeed());
  for (const tb of st.tables) { const d = pickDoubler(tb.id); if (d) add(pur.canBuyDoubler(d, tb.id), 'x2', () => pur.buyDoubler(d, tb.id)); }
  add(pur.canBuyTable(), 'NEW TABLE', () => { const ok = pur.buyTable(); tunePayTables(); return ok; });
  if (canUpgrade()) for (const tb of st.tables) {
    if (tb.lines.length < TABLE_DECK_COUNT) continue;
    const cost = tableUpgradeCost(tb.charms.length);
    if (st.cash >= cost) out.push({ cost, what: 'upgrade', buy: () => { pur.selectTable(tb.id); const ok = pur.upgradeTable(process.env.TYPE as CasinoBonusType | undefined ?? bestType(st.tables.indexOf(tb))); if (ok) { runLog.upgrades++; runLog.up ??= t; } return ok; } });
  }
  return out;
}
function nextGoal(): number {
  const costs: number[] = [];
  const push = (c: { cost: number; ok: boolean; reason?: string }) => { if (c.ok || c.reason === 'Not enough cash') costs.push(c.cost); };
  chooseDeckTable();
  push(pur.canBuyLine()); push(pur.canBuyAutoShuffle()); push(pur.canBuySpeed()); push(pur.canBuyTable());
  for (const tb of st.tables) { push(pur.canBuyMultiHand(tb.id)); const d = pickDoubler(tb.id); if (d) push(pur.canBuyDoubler(d, tb.id)); }
  const tb = pur.canBuyTable();
  if (tb.reason === 'Not enough cash' && tb.cost / rate < 900) return tb.cost;
  if (canUpgrade()) for (const x of st.tables) if (x.lines.length >= TABLE_DECK_COUNT) costs.push(tableUpgradeCost(x.charms.length));
  return costs.length ? Math.min(...costs) : Infinity;
}
function buyAll(): void {
  for (let g = 0; g < 600; g++) {
    const w = wanted();
    if (!w.length) break;
    w.sort((a, b) => a.cost - b.cost);
    const ti = w.findIndex((x) => x.what === 'NEW TABLE');
    if (ti > 0) w.unshift(...w.splice(ti, 1));
    const tb = pur.canBuyTable();
    if (ti < 0 && tb.reason === 'Not enough cash' && tb.cost / rate < 900) {
      const small = w.filter((x) => x.cost <= tb.cost * 0.02);
      if (!small.length) break;
      w.splice(0, w.length, ...small);
    }
    if (!w[0]!.buy()) break;
    ach.checkAll();
  }
}
const allMaxed = (): boolean => Object.values(ANGEL_UPGRADES).every((d) => (st.angel.levels[d.id] ?? 0) >= d.maxLevel);
function spendPlatinum(): string[] {
  const got: string[] = [];
  for (let again = true; again;) {
    again = false;
    for (const p of PRIORITY) {
      const [id, upTo] = p.split(':') as [string, string?];
      if (upTo && (st.angel.levels[id] ?? 0) >= Number(upTo)) continue;
      if (pur.buyAngelUpgrade(id)) { got.push(id); again = true; break; }
    }
  }
  return got;
}

// The game clock follows simulated time.
const T0 = Date.now();
Date.now = () => T0 + t * 1000;
// Rounds to finish before cashing out, run by run (the last one repeats).
// A run that needs more rounds than that to cash out plays them.
const PATTERN = (process.env.PATTERN ?? String(CHIPS_TARGET)).split(',').map(Number);
// KEY=value arguments override TABLE_TUNING. LOAD / SAVE carry a finished first
// run between calls (as JSON), so later runs can be compared without replaying it.
for (const kv of process.argv.slice(2).filter((a) => a.includes('='))) {
  const [k, v] = kv.split('=') as [string, string];
  if (k in TABLE_TUNING) (TABLE_TUNING as Record<string, number>)[k] = Number(v);
}
if (process.env.CM_AT) STAFF_ROLES.casino.tablesNeeded = Number(process.env.CM_AT);
let firstRun = 1;
if (process.env.LOAD) {
  const { snap, at, bank } = JSON.parse(readFileSync(process.env.LOAD, 'utf8'));
  t = at; firstRun = 2;
  st.loadFromJSON(snap);
  st.angel.levels = {};
  st.angel.angelsBanked = bank;
  spendPlatinum();
}
eng.shuffleAll({ silent: true, manual: false });
console.log(`Cash-out pattern: ${PATTERN.join(', ')} rounds a run · priority: ${PRIORITY.join(' > ')}`);
console.log('run  length  all hands (tables)  casino mgr  plat  total  1st full  1st upgrade  upgrades  bought');
runStart = t;
for (let run = firstRun; run <= MAX_RUNS; run++) {
  let hiredAt: number | null = null;
  const minTables = process.env.UNTIL_CM && st.staffMet.casino ? 0 : Number(process.env.TABLES ?? 0);
  for (;;) {
    buyAll();
    if (st.tables.some((x) => x.lines.length >= TABLE_DECK_COUNT)) runLog.full ??= t;
    if (st.staff.casino && hiredAt === null) { hiredAt = t; }
    if (runLog.hands !== undefined) runLog.tables ??= st.tables.length;
    if (st.runComplete && st.tables.length >= Math.min(st.tableCap, minTables) && (Math.min(st.tableCap, minTables) < STAFF_ROLES.casino.tablesNeeded || st.staff.casino)) {
      if (st.runRounds >= PATTERN[Math.min(run, PATTERN.length) - 1]!) break;
    }
    const need = nextGoal() - st.cash;
    const maxStep = t - runStart < 3600 ? 20 : 120;
    step(Math.min(maxStep, Math.max(1, Number.isFinite(need) ? need / rate : maxStep)));
    if (t - runStart > 72 * 3600) { console.log('run stalled'); process.exit(1); }
  }
  const plat = st.platinumPending;
  const len = t - runStart;
  pur.cashOut();
  windowsSeen = 0;
  if (run === 1 && process.env.SAVE) writeFileSync(process.env.SAVE, JSON.stringify({ snap: st.toJSON(), at: t, bank: st.angel.angelsBanked }));
  const bought = spendPlatinum();
  const since = (x?: number): string => x === undefined ? '-' : fmtT(x - runStart);
  console.log(`${String(run).padStart(3)}  ${fmtT(len).padStart(6)}  ${`${since(runLog.hands)} (${runLog.tables})`.padStart(18)}  ${since(hiredAt ?? undefined).padStart(10)}  ${String(plat).padStart(4)}  ${fmtT(t).padStart(6)}  ${since(runLog.full).padStart(8)}  ${since(runLog.up).padStart(11)}  ${String(runLog.upgrades).padStart(8)}  ${bought.join(', ')}`);
  runStart = t;
  royalsFrom = st.stats.royalFlushesFound;
  runLog = { upgrades: 0 };
  eng.shuffleAll({ silent: true, manual: false });
  if (allMaxed()) { console.log(`\nEVERYTHING BOUGHT after ${run} runs · ${fmtT(t)} of play · income mult ×${computeAngelEffects(st.angel.levels, st.angel.angelsLifetime).incomeMult.toFixed(2)}`); break; }
}
console.log(`Collection laps (on-screen play) ended at: ${lapEnds.map(fmtT).join(', ') || 'none yet'}`);
console.log(`Each took: ${lapEnds.map((x, i) => fmtT(x - (lapEnds[i - 1] ?? 0))).join(', ')}`);
