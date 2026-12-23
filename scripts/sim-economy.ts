/**
 * Economy simulator — drives the REAL game engine (GameState, ShuffleEngine,
 * Purchases, AchievementEngine) with a greedy bot, so it never drifts from
 * the game the way a hand-copied shadow does.
 *
 *   npm run sim                 # 72h, every policy
 *   npm run sim -- 24           # 24h
 *   npm run sim -- 72 upgrade   # one policy
 *   npm run sim -- 72 all deckPriceStep=8 upgradeBase=5e9 flush_10=0.5
 *                               # try TABLE_TUNING / charm values
 *
 * How time passes: each step runs a few real shuffle ticks, then scales
 * their counters (cash, stats, unique shuffles, hand-upgrade hits…) up to
 * the step's length — the same estimate the game uses for offline time.
 * Achievements are checked after every step, so Shuffle Master / Line
 * Collector / Flush Master gates open at the right moment.
 *
 * The bot: clicks 0.7 shuffles/s until Auto-Shuffle, then idles. It buys
 * the cheapest affordable purchase it wants, repeatedly. Policies decide
 * whether it upgrades full tables and buys new tables. No prestige.
 */
import './sim-shim';
import { staffTablesNeeded } from '../src/game/visitors';
import { GameState, DOUBLER_PREFERENCE, type TableDoubler } from '../src/game/state';
import { ShuffleEngine } from '../src/game/shuffle';
import { Purchases } from '../src/game/purchase';
import { AchievementEngine } from '../src/game/achievementEngine';
import { computeAutoInterval, lineCost } from '../src/game/economy';
import { TABLE_DECK_COUNT, TABLE_TUNING, tableUpgradeCost, newTableCost, tableDeckPriceMult } from '../src/game/tables';
import { boostShare, isSuitTarget } from '../src/game/boosts';
import { CASINO_BONUSES, CASINO_BONUS_IDS, tableTypeName, type CasinoBonusType } from '../src/game/casinos';
import type { HandType } from '../src/core/types';

interface Policy {
  name: string;
  upgradeTables: boolean;
  buyTables: boolean;
  /** Buy a new table as soon as it's affordable (players chase tables),
   *  instead of strictly the cheapest purchase first. */
  tablesFirst?: boolean;
}

const POLICIES: Policy[] = [
  { name: 'decks-only', upgradeTables: false, buyTables: false },
  { name: 'tables', upgradeTables: false, buyTables: true },
  // Upgrading takes the first cash-out's talent, so this one starts with it.
  { name: 'upgrade', upgradeTables: true, buyTables: true },
  { name: 'eager', upgradeTables: false, buyTables: true, tablesFirst: true },
];

const CLICKS_PER_SEC = 0.7;
const REAL_TICKS_PER_STEP = 4;

const fmt = (n: number): string => {
  const a = Math.abs(n);
  if (a >= 1e15) return `$${n.toExponential(2)}`;
  if (a >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
};
const fmtT = (sec: number): string =>
  sec < 90 ? `${sec.toFixed(0)}s` : sec < 5400 ? `${(sec / 60).toFixed(1)}m` : `${(sec / 3600).toFixed(2)}h`;

interface Engine {
  shuffleAll(o: { silent?: boolean; manual?: boolean }): void;
  _snap(): Record<string, number>;
  _applyScaled(a: Record<string, number>, b: Record<string, number>, hits: Record<string, number>, extra: number): void;
  _tickContext(): unknown;
  _detectOptions(ctx: unknown, table: unknown, combo: number): object;
  hitTallies: Record<string, number>[];
}

/** Share of a table's income by hand type (sampled with its real multipliers). */
function incomeShare(st: GameState, eng: Engine, tableIdx = 0, decks = 1500): Record<string, number> {
  const opts = eng._detectOptions(eng._tickContext(), st.tables[tableIdx], 1);
  const deck = st.tables[tableIdx]!.lines[0]!.deck;
  const saved = deck.cards.slice();
  const by: Record<string, number> = {};
  let total = 0;
  for (let i = 0; i < decks; i++) {
    deck.shuffle();
    const out = st.handDetector.detect(deck.cards, opts);
    for (const h of out.hands) { by[h.type] = (by[h.type] ?? 0) + h.score; total += h.score; }
  }
  deck.cards.splice(0, deck.cards.length, ...saved);
  for (const k of Object.keys(by)) by[k] = by[k]! / Math.max(1e-9, total);
  return by;
}

const pct = (x: number): string => `${(x * 100).toFixed(0)}%`;
const shareLine = (by: Record<string, number>): string =>
  Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${pct(v)}`).join(' · ');

export function simulate(policy: Policy, hours: number, quiet = false) {
  const st = new GameState();
  const eng = new ShuffleEngine(st) as unknown as Engine;
  const pur = new Purchases(st);
  const ach = new AchievementEngine(st);
  ach.silent = true;
  eng.shuffleAll({ silent: true, manual: false });

  if (policy.upgradeTables) st.angel.levels['table_upgrades'] = 1;

  let t = 0;
  let tickCarry = 0;
  let lastRate = 1; // $/s, refreshed each step
  const events: { t: number; what: string; cost: number }[] = [];
  const checkpoints: string[] = [];
  const mark = (what: string, cost: number) => events.push({ t, what, cost });
  const tierSeen: Record<string, number> = {};

  const shufflesPerSec = (): number =>
    st.shop.autoShuffleUnlocked && st.shop.autoShuffleEnabled
      ? 1000 / computeAutoInterval(st.shop.autoShuffleSpeedTier, st.angel.levels['velocity'] ?? 0)
      : CLICKS_PER_SEC;

  /** Advance game time by `dt` seconds. */
  function step(dt: number): void {
    const want = dt * shufflesPerSec() + tickCarry;
    const ticks = Math.floor(want);
    tickCarry = want - ticks;
    t += dt;
    if (ticks <= 0) return;
    const real = Math.min(ticks, REAL_TICKS_PER_STEP);
    const cash0 = st.cash;
    const before = eng._snap();
    const tally: Record<string, number> = {};
    eng.hitTallies.push(tally);
    for (let i = 0; i < real; i++) eng.shuffleAll({ silent: true, manual: false });
    eng.hitTallies.pop();
    if (ticks > real) eng._applyScaled(before, eng._snap(), tally, (ticks - real) / real);
    lastRate = Math.max(1e-9, (st.cash - cash0) / dt);
    ach.checkAll();
    // Staff join as soon as they apply: the Floor Manager at 2 tables, the
    // Pit Boss at 6 (he unlocks the ×2 payouts). Flags only: the bot doesn't
    // empty tip jars, claim missions or play challenges.
    if (!st.staff.floor && st.tables.length >= staffTablesNeeded(st, 'floor')) { st.staff.floor = true; mark('hire Floor Manager', 0); }
    if (!st.staff.pit && st.tables.length >= staffTablesNeeded(st, 'pit')) { st.staff.pit = true; mark('hire Pit Boss', 0); }
    for (const [id, tier] of Object.entries(st.achievementTiers)) {
      if ((id === 'shuffle_master' || id === 'line_collector') && tier > (tierSeen[id] ?? 0)) {
        tierSeen[id] = tier;
        mark(`${id} T${tier}`, 0);
      }
    }
  }

  /** The ×2 the bot buys for a table: the first one unlocked of Full House,
   *  Flush, Straight (one per table). */
  function pickDoubler(tableId: number): TableDoubler | null {
    return DOUBLER_PREFERENCE.find((d) => !pur.canBuyDoubler(d, tableId).locked) ?? null;
  }
  /** Point New Deck at the table with the cheapest next deck. */
  function chooseDeckTable(): void {
    const cap = st.maxLines + 1;
    const open = st.tables.filter((x) => x.lines.length < Math.min(cap, TABLE_DECK_COUNT));
    if (!open.length) return;
    open.sort((a, b) => pur.deckCost(a.id) - pur.deckCost(b.id) || a.id - b.id);
    if (st.activeTableId !== open[0]!.id) pur.selectTable(open[0]!.id);
  }

  /** The table type that earns the most on that table. */
  function bestCharm(tableIdx: number): CasinoBonusType {
    const by = incomeShare(st, eng, tableIdx, 400);
    let best: CasinoBonusType = CASINO_BONUS_IDS[0]!;
    let bestGain = -1;
    for (const id of CASINO_BONUS_IDS) {
      const d = CASINO_BONUSES[id];
      // Suits get their share of every hand, a quarter on average.
      const gain = d.value * (isSuitTarget(d.target) ? 0.25 : Object.entries(by)
        .reduce((n, [hand, x]) => n + x * boostShare(d.target, hand as HandType, []), 0));
      if (gain > bestGain) { bestGain = gain; best = id; }
    }
    return best;
  }

  /** Every purchase the bot would make right now, with its cost. */
  function wanted(): { cost: number; what: string; buy: () => boolean }[] {
    const out: { cost: number; what: string; buy: () => boolean }[] = [];
    const add = (c: { ok: boolean; cost: number }, what: string, buy: () => boolean, cost = c.cost) => {
      if (c.ok) out.push({ cost, what, buy });
    };
    chooseDeckTable();
    add(pur.canBuyLine(), `deck ${st.totalLines() + 1} (T${st.activeTableId})`, () => pur.buyLine());
    for (const tb of st.tables) add(pur.canBuyMultiHand(tb.id), `multi-hand ${tb.multiHand + 1} (T${tb.id})`, () => pur.buyMultiHand(tb.id));
    add(pur.canBuyAutoShuffle(), 'AUTO-SHUFFLE', () => pur.buyAutoShuffle());
    add(pur.canBuySpeed(), `speed ${st.shop.autoShuffleSpeedTier + 1}`, () => pur.buySpeed());
    for (const tb of st.tables) { const d = pickDoubler(tb.id); if (d) add(pur.canBuyDoubler(d, tb.id), `${d} x2 (T${tb.id})`, () => pur.buyDoubler(d, tb.id)); }
    if (policy.buyTables) add(pur.canBuyTable(), `NEW TABLE ${st.tables.length + 1}`, () => pur.buyTable());
    if (policy.upgradeTables) {
      for (const tb of st.tables) {
        if (tb.lines.length < TABLE_DECK_COUNT) continue;
        const id = tb.id;
        const cost = tableUpgradeCost(tb.charms.length);
        if (st.cash >= cost) {
          out.push({
            cost,
            what: `UPGRADE T${id} -> LV${tb.charms.length + 2}`,
            buy: () => {
              const idx = st.tables.findIndex((x) => x.id === id);
              const charm = bestCharm(idx);
              pur.selectTable(id);
              const ok = pur.upgradeTable(charm);
              if (ok) events[events.length] = { t, what: `  type: ${tableTypeName(charm)}`, cost: 0 };
              return ok;
            },
          });
        }
      }
    }
    return out;
  }

  /** Cheapest thing the bot is saving for (affordable or not). */
  function nextGoalCost(): number {
    const costs: number[] = [];
    const push = (c: { cost: number; ok: boolean; reason?: string }) => {
      if (c.ok || c.reason === 'Not enough cash') costs.push(c.cost);
    };
    chooseDeckTable();
    push(pur.canBuyLine());
    for (const tb of st.tables) push(pur.canBuyMultiHand(tb.id));
    push(pur.canBuyAutoShuffle());
    push(pur.canBuySpeed());
    for (const tb of st.tables) { const d = pickDoubler(tb.id); if (d) push(pur.canBuyDoubler(d, tb.id)); }
    if (policy.buyTables) push(pur.canBuyTable());
    if (policy.tablesFirst) {
      const tb = pur.canBuyTable();
      if (tb.reason === 'Not enough cash' && tb.cost / lastRate < 900) return tb.cost;
    }
    if (policy.upgradeTables) for (const tb of st.tables) {
      if (tb.lines.length >= TABLE_DECK_COUNT) costs.push(tableUpgradeCost(tb.charms.length));
    }
    return costs.length ? Math.min(...costs) : Infinity;
  }

  const end = hours * 3600;
  const cps = [600, 1800, 3600, 3 * 3600, 6 * 3600, 12 * 3600, 24 * 3600, 48 * 3600, 72 * 3600].filter((x) => x <= end);
  let nextCp = 0;
  // Average income since the previous checkpoint. The per-step rate is
  // one scaled sample (a single Straight Flush in it swings it 10×), so
  // the average is the number to compare between runs.
  let cpMoney = 0;
  let cpT = 0;
  while (t < end) {
    // Buy greedily, cheapest first.
    for (let guard = 0; guard < 500; guard++) {
      const w = wanted();
      if (!w.length) break;
      w.sort((a, b) => a.cost - b.cost);
      if (policy.tablesFirst) {
        const ti = w.findIndex((x) => x.what.startsWith('NEW TABLE'));
        if (ti > 0) w.unshift(...w.splice(ti, 1));
        // Saving up: once the next table is within ~15 min of income,
        // only small buys (≤2% of its price) until it's bought.
        const tb = pur.canBuyTable();
        if (ti < 0 && tb.reason === 'Not enough cash' && tb.cost / lastRate < 900) {
          const small = w.filter((x) => x.cost <= tb.cost * 0.02);
          if (!small.length) break;
          w.splice(0, w.length, ...small);
        }
      }
      const pick = w[0]!;
      if (!pick.buy()) break;
      if (!pick.what.startsWith('deck') || st.totalLines() % 10 === 0 || st.totalLines() <= 6) mark(pick.what, pick.cost);
      ach.checkAll();
    }
    // Step to the next purchase (bounded so achievements stay accurate).
    const need = nextGoalCost() - st.cash;
    const maxStep = t < 3600 ? 20 : t < 6 * 3600 ? 120 : 600;
    const dt = Math.min(maxStep, Math.max(1, Number.isFinite(need) ? need / lastRate : maxStep), end - t);
    step(dt);
    while (nextCp < cps.length && t >= cps[nextCp]!) {
      const avg = (st.stats.lifetimeMoney - cpMoney) / Math.max(1, t - cpT);
      cpMoney = st.stats.lifetimeMoney;
      cpT = t;
      checkpoints.push(
        `${fmtT(cps[nextCp]!).padStart(6)}  avg ${fmt(avg).padStart(10)}/s  now ${fmt(lastRate).padStart(10)}/s  cash ${fmt(st.cash).padStart(10)}  ` +
        `decks ${String(st.totalLines()).padStart(3)}  tables ${st.tables.length}  charms ${st.totalCharms()}  ` +
        `MH ${st.tables.map((x) => x.multiHand).join('/')}  speed ${st.shop.autoShuffleSpeedTier}  SM T${st.achievementTiers['shuffle_master'] ?? 0}  ` +
        `per table ${st.tables.map((x) => x.lines.length + (x.charms.length ? '*' + x.charms.length : '')).join('/')}`,
      );
      if (cps[nextCp]! >= 24 * 3600 && cps[nextCp]! % (24 * 3600) === 0) checkpoints.push('          income by hand (table 1): ' + shareLine(incomeShare(st, eng)));
      nextCp++;
    }
  }

  if (!quiet) {
    console.log(`\n===== ${policy.name} — ${hours}h =====`);
    for (const e of events) console.log(`  ${fmtT(e.t).padStart(7)}  ${e.what.padEnd(30)} ${e.cost ? fmt(e.cost) : ''}`);
    console.log('  --- checkpoints (avg income since last checkpoint / income this step / cash / build) ---');
    for (const c of checkpoints) console.log('  ' + c);
  }
  return { events, checkpoints, state: st };
}

// ---- CLI ----
const isMain = process.argv[1] && /sim-economy\.(ts|js|mjs)$/.test(process.argv[1]);
if (isMain) {
  const args = process.argv.slice(2);
  const sets = args.filter((a) => a.includes('='));
  const pos = args.filter((a) => !a.includes('='));
  const hours = Number(pos[0] ?? 72) || 72;
  const only = pos[1] && pos[1] !== 'all' ? pos[1] : undefined;
  for (const kv of sets) {
    const [k, v] = kv.split('=') as [string, string];
    if (k in TABLE_TUNING) (TABLE_TUNING as Record<string, number>)[k] = Number(v);
    else if (k in CASINO_BONUSES) (CASINO_BONUSES[k as CasinoBonusType] as { value: number }).value = Number(v);
    else console.warn(`unknown setting ${k}`);
  }
  console.log('Tuning:', JSON.stringify(TABLE_TUNING), CASINO_BONUS_IDS.map((id) => `${id}=${CASINO_BONUSES[id].value}`).join(' '));
  console.log('Price ladders:');
  for (const ord of [0, 1, 2, 4]) {
    console.log(`  table ${ord + 1} decks: ` + [2, 10, 25, 40, 52].map((n) => `#${n} ${fmt(lineCost(n - 2) * tableDeckPriceMult(ord, 0))}`).join('  '));
  }
  console.log('  new table: ' + [1, 2, 3, 4, 6, 8, 11].map((n) => `T${n + 1} ${fmt(newTableCost(n))}`).join('  '));
  console.log('  table upgrade: ' + [0, 1, 2, 3, 5].map((n) => `LV${n + 2} ${fmt(tableUpgradeCost(n))}`).join('  '));
  for (const p of POLICIES) if (!only || p.name === only) simulate(p, hours);
}
