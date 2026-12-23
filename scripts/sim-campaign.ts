/**
 * Campaign simulator — first launch to "everything unlocked": plays run
 * after run with the real engine (eager bot from sim-economy), hires staff
 * as they become available, cashes out on a policy, and spends platinum on
 * a priority list until every platinum upgrade is maxed. Also estimates
 * when the Hands collection completes (pay tables), counting only on-screen
 * play (offline time doesn't add hands).
 *
 *   npx tsx scripts/sim-campaign.ts [chipsTarget=2] [maxRuns=80]
 */
import './sim-shim';
import { GameState, DOUBLER_PREFERENCE, type TableDoubler } from '../src/game/state';
import { ShuffleEngine, FLOOR_SAMPLE_THRESHOLD, FLOOR_SAMPLE_DECKS } from '../src/game/shuffle';
import { Purchases } from '../src/game/purchase';
import { AchievementEngine } from '../src/game/achievementEngine';
import { computeAutoInterval } from '../src/game/economy';
import { TABLE_DECK_COUNT, tableUpgradeCost } from '../src/game/tables';
import { CASINO_BONUS_IDS, type CasinoBonusType } from '../src/game/casinos';
import { ANGEL_UPGRADES } from '../src/game/angelPrestige';
import { openRole, hireStaff } from '../src/game/visitors';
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
  'house_edge', 'seed_money', 'head_start', 'table_deeds', 'marketing', 'operations', 'velocity', 'staff_contracts',
  'auto_tables', 'auto_shop', 'auto_upgrades', 'auto_decks', 'auto_tips', 'auto_pit', 'combo_unlock', 'combo_amp', 'jackpot_seed', 'hot_streak', 'charm_forge', 'pay_keep', 'hand_memory',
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
// Hands collection estimate: windows seen while on screen.
let windowsSeen = 0;
const N_ALL = 2_598_960;
const N_TRACKED = TRACKED_HANDS.reduce((n, h) => n + HAND_TOTALS[h], 0);
let collectionDoneAt: number | null = null;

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
  if (collectionDoneAt === null) {
    // Expected hands still missing ≈ n·e^(−W/N); done when under half a hand.
    if (N_TRACKED * Math.exp(-windowsSeen / N_ALL) < 0.5) collectionDoneAt = t;
  }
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
  // Staff join as soon as they can; full tip jars get emptied.
  for (let r = openRole(st); r; r = openRole(st)) hireStaff(st, r);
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
function wanted(): { cost: number; what: string; buy: () => boolean }[] {
  const out: { cost: number; what: string; buy: () => boolean }[] = [];
  const add = (c: { ok: boolean; cost: number }, what: string, buy: () => boolean) => { if (c.ok) out.push({ cost: c.cost, what, buy }); };
  chooseDeckTable();
  add(pur.canBuyLine(), 'deck', () => pur.buyLine());
  for (const tb of st.tables) add(pur.canBuyMultiHand(tb.id), 'mh', () => pur.buyMultiHand(tb.id));
  add(pur.canBuyAutoShuffle(), 'auto', () => pur.buyAutoShuffle());
  add(pur.canBuySpeed(), 'speed', () => pur.buySpeed());
  for (const tb of st.tables) { const d = pickDoubler(tb.id); if (d) add(pur.canBuyDoubler(d, tb.id), 'x2', () => pur.buyDoubler(d, tb.id)); }
  add(pur.canBuyTable(), 'NEW TABLE', () => pur.buyTable());
  for (const tb of st.tables) {
    if (tb.lines.length < TABLE_DECK_COUNT) continue;
    const cost = tableUpgradeCost(tb.charms.length);
    if (st.cash >= cost) out.push({ cost, what: 'upgrade', buy: () => { pur.selectTable(tb.id); return pur.upgradeTable(CASINO_BONUS_IDS[0] as CasinoBonusType); } });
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
  for (const x of st.tables) if (x.lines.length >= TABLE_DECK_COUNT) costs.push(tableUpgradeCost(x.charms.length));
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

// The game clock follows simulated time (the platinum ladder reads run time).
const T0 = Date.now();
Date.now = () => T0 + t * 1000;
// Cash-out targets, cycled run by run: "2" = every hour for 2; "5,2,2" =
// an overnight run for 5 then two 1-hour runs (checking in twice a day).
const PATTERN = (process.env.PATTERN ?? String(CHIPS_TARGET)).split(',').map(Number);
eng.shuffleAll({ silent: true, manual: false });
console.log(`Cash-out pattern: ${PATTERN.join(', ')} platinum per run (cycled) · priority: ${PRIORITY.join(' > ')}`);
console.log('run  length  to 12 tables  plat  total  bought');
let runStart = 0;
for (let run = 1; run <= MAX_RUNS; run++) {
  let hiredAt: number | null = null;
  let waitedFrom = 0;
  for (;;) {
    buyAll();
    if (st.staff.casino && hiredAt === null) { hiredAt = t; waitedFrom = t; }
    if (hiredAt !== null) {
      const p = st.platinumPending;
      if (p >= PATTERN[(run - 1) % PATTERN.length]!) break;
      void waitedFrom;
    }
    const need = nextGoal() - st.cash;
    const maxStep = t - runStart < 3600 ? 20 : 120;
    step(Math.min(maxStep, Math.max(1, Number.isFinite(need) ? need / rate : maxStep)));
    if (t - runStart > 72 * 3600) { console.log('run stalled'); process.exit(1); }
  }
  const plat = st.platinumPending;
  const len = t - runStart;
  const to12 = (hiredAt ?? t) - runStart;
  pur.cashOut();
  const bought = spendPlatinum();
  console.log(`${String(run).padStart(3)}  ${fmtT(len).padStart(6)}  ${fmtT(to12).padStart(12)}  ${String(plat).padStart(4)}  ${fmtT(t).padStart(6)}  ${bought.join(', ')}`);
  runStart = t;
  eng.shuffleAll({ silent: true, manual: false });
  if (allMaxed()) { console.log(`\nEVERYTHING BOUGHT after ${run} runs · ${fmtT(t)} of play · income mult ×${computeAngelEffects(st.angel.levels, st.angel.angelsLifetime).incomeMult.toFixed(2)}`); break; }
}
console.log(`Hands collection complete (pay tables) after ~${collectionDoneAt === null ? 'not yet' : fmtT(collectionDoneAt)} of on-screen play`);
