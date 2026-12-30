/**
 * Bonus Runs simulator: plays the start of a bonus casino from a save, once for
 * every boost and handicap, and prints how far each goal gets. Goal sizes in
 * src/game/bonusRun.ts come from this.
 *
 *   SAVE12=/tmp/s12.json npx tsx scripts/sim-campaign.ts      (makes the save)
 *   npx tsx scripts/sim-bonus.ts /tmp/s12.json [minutes=60] [term …]
 *
 * TAPS=n taps a second (default 1.5; a third of that once Auto-Shuffle runs).
 * CHAIN_MIN=n stops pressing for PAUSE seconds (default 15) every n minutes, so the Shuffle Chain slides (default 10).
 * PERKS=house_edge:5,velocity:2 plays a player with more talents.
 */
import './sim-shim';
import { chainSpeedOf } from '../src/game/comboLapse';
import { pauseChain } from './sim-pause';
import { readFileSync } from 'node:fs';
import { GameState, autoDoubler, type StateSnapshot } from '../src/game/state';
import { ShuffleEngine } from '../src/game/shuffle';
import { Purchases } from '../src/game/purchase';
import { AchievementEngine } from '../src/game/achievementEngine';
import { computeAutoInterval } from '../src/game/economy';
import { TABLE_DECK_COUNT } from '../src/game/tables';
import { hireStaff, openRole } from '../src/game/visitors';
import { addTips, collectTips, tipsFull } from '../src/game/floorManager';
import { rushBonus, rushBuildMs, rushDurationMs } from '../src/game/rushHour';
import { BOOST_IDS, HANDICAP_IDS, type BonusPicks, type BoostId, type HandicapId } from '../src/game/bonusRun';
import { bonusPower, openBonusCasino } from '../src/game/bonusSession';

const [file, mins = '60', ...only] = process.argv.slice(2);
const MINUTES = Number(mins);
const TAPS = Number(process.env.TAPS ?? 1.5);
/** The player drops the Shuffle Chain this often. */
const CHAIN_S = Number(process.env.CHAIN_MIN ?? 10) * 60;
const save = JSON.parse(readFileSync(file!, 'utf8')) as StateSnapshot;
for (const p of (process.env.PERKS ?? '').split(',').filter(Boolean)) {
  const [id, n] = p.split(':') as [string, string];
  (save.angel as { levels: Record<string, number> }).levels[id] = Number(n);
}
type Eng = { shuffleAll(o: object): void; _snap(): Record<string, number>; _applyScaled(a: object, b: object, h: object, x: number): void; hitTallies: object[] };

function play(boost: string, handicap: string): string {
  const s = new GameState();
  s.loadFromJSON(JSON.parse(JSON.stringify(save)));
  const power = bonusPower(s);
  openBonusCasino(s, { boost: boost as BoostId, handicap: handicap as HandicapId, goal: 'every_hand', reward: 'cash' } as BonusPicks, 1);
  const run = s.bonusRun!;
  const eng = new ShuffleEngine(s) as unknown as Eng;
  const pur = new Purchases(s);
  const ach = new AchievementEngine(s);
  ach.silent = true;
  let carry = 0, windows = 0, rate = 0, five = 0, book = 0, royal = 0;
  const at: Record<number, string> = {};
  const DT = 2;
  const buy = (): void => {
    for (let g = 0; g < 200; g++) {
      const opts: { cost: number; go: () => boolean }[] = [];
      const add = (c: { ok: boolean; cost: number }, go: () => boolean): void => { if (c.ok) opts.push({ cost: c.cost, go }); };
      const open = s.tables.filter((x) => x.lines.length < Math.min(s.maxLines + 1, TABLE_DECK_COUNT)).sort((a, b) => pur.deckCost(a.id) - pur.deckCost(b.id));
      if (open.length) { pur.selectTable(open[0]!.id); add(pur.canBuyLine(), () => pur.buyLine()); }
      for (const t of s.tables) {
        add(pur.canBuyMultiHand(t.id), () => pur.buyMultiHand(t.id));
        const d = t.doubler ?? autoDoubler(t.id);
        const c = pur.canBuyDoubler(d, t.id);
        if (!c.locked) add(c, () => pur.buyDoubler(d, t.id));
      }
      add(pur.canBuyAutoShuffle(), () => pur.buyAutoShuffle());
      add(pur.canBuySpeed(), () => pur.buySpeed());
      add(pur.canBuyCombo(), () => pur.buyCombo());
      const table = pur.canBuyTable();
      add(table, () => pur.buyTable());
      if (!opts.length) return;
      opts.sort((a, b) => a.cost - b.cost);
      // Saves for the next table once it's a few minutes away.
      if (!table.ok && table.reason === 'Not enough cash' && s.cash > 0 && table.cost / Math.max(rate, 1e-9) < 180) return;
      if (!(table.ok ? pur.buyTable() : opts[0]!.go())) return;
    }
  };
  for (let t = DT; t <= MINUTES * 60; t += DT) {
    run.playedMs = t * 1000;
    const auto = s.shop.autoShuffleUnlocked && s.shop.autoShuffleEnabled ? 1000 / computeAutoInterval(s.shop.autoShuffleSpeedTier, s.angel.levels['velocity'] ?? 0) : 0;
    const taps = auto && handicap !== 'no_auto' ? TAPS / 3 : TAPS;
    const want = DT * (auto + taps) + carry;
    const ticks = Math.floor(want);
    carry = want - ticks;
    const cash0 = s.cash;
    if (ticks) {
      const real = Math.min(ticks, 2);
      const before = eng._snap(), tally = {};
      eng.hitTallies.push(tally);
      // The shuffles that aren't really played count for the chain too.
      const chained = s.shop.comboUnlocked && ticks > real ? (taps / (taps + auto)) * (ticks - real) : 0;
      if (t % CHAIN_S < DT) pauseChain(s.combo, chainSpeedOf(s));
      s.combo.count += chained;
      for (let i = 0; i < real; i++) {
        const manual = Math.random() < taps / (taps + auto);
        if (manual) s.combo.lastClickAt = Date.now();
        eng.shuffleAll({ silent: true, manual });
      }
      eng.hitTallies.pop();
      if (ticks > real) eng._applyScaled(before, eng._snap(), tally, (ticks - real) / real);
    }
    const decks = s.totalLines();
    windows += ticks * decks * 48;
    if (s.tables.length >= 4 && s.staff.floor) {
      const on = rushDurationMs(s);
      const more = (s.cash - cash0) * rushBonus(s) * on / (on + rushBuildMs(s));
      s.cash += more; s.stats.runMoney += more;
    }
    if (s.staff.floor) for (const tb of s.tables) { addTips(tb, s.cash - cash0, DT * 1000, s); if (tipsFull(tb)) collectTips(s, tb.id); }
    rate = rate * 0.8 + 0.2 * (s.cash - cash0) / DT;
    ach.checkAll();
    for (let r = openRole(s); r; r = openRole(s)) hireStaff(s, r);
    buy();
    const m = t / 60;
    if (!five && s.tables.length >= 5) five = m;
    if (!royal && ((ticks / DT) * decks * 600 * 48 * 4) / 2_598_960 >= 3) royal = m;
    if (!book && 2_598_960 * 0.5 * Math.exp(-windows / 2_598_960) < 0.5) book = m;
    const f = run.from, st = s.stats, e = (n: number): string => n.toExponential(1);
    if ([10, 15, 20, 25, 30, 40, 45, 60, 90, 120].includes(m)) {
      at[m] = `${String(m).padStart(3)}m earned/p ${e(st.runMoney / power)} best/p ${e(run.best / power)} quads ${st.fourOfAKindsFound - f['fourOfAKindsFound']!} sf ${st.straightFlushesFound - f['straightFlushesFound']!} decks ${e(st.totalShuffles - f['totalShuffles']!)} tables ${s.tables.length}x${decks}`;
    }
  }
  return `${boost} / ${handicap}  power ${power.toExponential(2)}  5 tables ${five.toFixed(0)}m · 3 royals per 10 min from ${royal.toFixed(0)}m · book ${book.toFixed(0)}m\n${Object.values(at).map((x) => '   ' + x).join('\n')}`;
}
const NONE = 'none';
const pairs = [[NONE, NONE], ...BOOST_IDS.map((b) => [b, NONE]), ...HANDICAP_IDS.map((h) => [NONE, h])] as [string, string][];
for (const [b, h] of pairs) if (!only.length || only.includes(b === NONE ? h : b)) console.log(play(b, h));
