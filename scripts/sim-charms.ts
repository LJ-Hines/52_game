/**
 * Lucky Charm check — what each charm is worth, measured with the real
 * engine, against the +2% to +10% on every hand that charms gave before
 * Dec 2026.
 *
 *   npm run sim:charms
 *
 * 1. How much each charm lifts a table's income: on a plain table, and on a
 *    table whose ×2 matches it.
 * 2. What a box is worth on average once its charm is placed well.
 */
import './sim-shim';
import { ShuffleEngine } from '../src/game/shuffle';
import { BOX } from '../src/game/challenges';
import { CHARMS, CHARM_TARGETS, RARITIES, RARITY_ORDER, charmFit, charmPct, type CharmTarget, type Rarity } from '../src/game/luckyCharms';
import { isSuitTarget } from '../src/game/boosts';
import { simulate } from './sim-economy';
import { PAYOUT_LEVELS } from '../src/game/tables';
import type { TableDoubler } from '../src/game/state';
import type { DetectOptions } from '../src/core/HandDetector';

const DECKS = 60_000;
const OLD: Record<Rarity, number> = { common: 0.02, uncommon: 0.04, rare: 0.06, epic: 0.08, legendary: 0.10 };
const pct = (x: number): string => `${(x * 100).toFixed(1)}%`.padStart(7);

// A real save a few hours past the Pit Boss, so Hand Upgrades are lifelike.
const { state } = simulate({ name: 'eager', upgradeTables: false, buyTables: true, tablesFirst: true }, 6, true);
const eng = new ShuffleEngine(state) as unknown as { _tickContext(): unknown; _detectOptions(c: unknown, t: unknown, combo: number): DetectOptions };
const table = state.tables[0]!;

/** Income by hand and by suit share on `table` with this ×2, no charms. */
function shares(doubler: TableDoubler | null): (t: CharmTarget) => number {
  table.doubler = doubler; table.doublerLevel = doubler ? PAYOUT_LEVELS : 0;
  const opts = eng._detectOptions(eng._tickContext(), table, 1);
  const deck = table.lines[0]!.deck;
  const by: Record<string, number> = {};
  let total = 0, runs = 0;
  // Straight flushes are too rare to sample: use their exact odds instead
  // (48 windows a deck, 36 + 4 hands in 2,598,960) at the pay they'd score.
  for (let i = 0; i < DECKS; i++) {
    deck.shuffle();
    for (const h of state.handDetector.detect(deck.cards, opts).hands) {
      if (h.type === 'Straight Flush' || h.type === 'Royal Flush') { runs++; continue; }
      by[h.type] = (by[h.type] ?? 0) + h.score;
      total += h.score;
    }
  }
  const cards = deck.cards.slice(0, 5);
  const pay = (hand: 'Straight Flush' | 'Royal Flush', base: number): number => base * (opts.improvementMult?.(hand, cards) ?? 1) * (opts.globalMultiplier ?? 1);
  by['Straight Flush'] = DECKS * 48 * (36 * pay('Straight Flush', 480) + 4 * pay('Royal Flush', 960)) / 2_598_960;
  total += by['Straight Flush']!;
  console.log(`  (${runs} straight flushes sampled, ${(DECKS * 48 * 40 / 2_598_960).toFixed(0)} expected)`);
  return (t) => t === 'All' ? 1 : isSuitTarget(t) ? 0.25 : (by[t] ?? 0) / total;
}

const plain = shares(null);
const onX2: Record<string, (t: CharmTarget) => number> = { Flush: shares('Flush'), Straight: shares('Straight'), 'Full House': shares('Full House') };

console.log('\nCHARM                    Common .. Legendary   lifts a plain table        on its own ×2 table     game estimate');
for (const t of CHARM_TARGETS) {
  const lo = { rarity: 'common' as const, target: t }, hi = { rarity: 'legendary' as const, target: t };
  const lift = (share: number): string => `${pct(share * CHARMS[t]!.step)} .. ${pct(share * CHARMS[t]!.step * 5)}`;
  table.doubler = null; table.doublerLevel = 0;
  console.log(`${CHARMS[t]!.name.padEnd(24)} ${charmPct(lo).padStart(6)} .. ${charmPct(hi).padEnd(8)}  ${lift(plain(t))}   ${(onX2[t] ? lift(onX2[t]!(t)) : '').padEnd(20)}   ${pct(charmFit(state, lo, table))}`);
}
console.log(`${'OLD: every hand'.padEnd(24)} ${'+2%'.padStart(6)} .. ${'+10%'.padEnd(8)}  ${pct(0.02)} .. ${pct(0.10)}`);

const wTotal = CHARM_TARGETS.reduce((n, t) => n + CHARMS[t]!.weight, 0);
const rTotal = RARITY_ORDER.reduce((n, r) => n + BOX.weights[r], 0);
const steps = RARITY_ORDER.reduce((n, r) => n + BOX.weights[r] / rTotal * RARITIES[r].steps, 0);
const avg = (share: (t: CharmTarget) => number): number => steps * CHARM_TARGETS.reduce((n, t) => n + CHARMS[t]!.weight / wTotal * CHARMS[t]!.step * share(t), 0);
console.log(`\nAverage charm from a box: new ${pct(avg(plain))} on a plain table, ${pct(avg((t) => (onX2[t] ?? plain)(t)))} matched to a ×2; old ${pct(RARITY_ORDER.reduce((n, r) => n + BOX.weights[r] / rTotal * OLD[r], 0))}`);
