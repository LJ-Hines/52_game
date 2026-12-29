/**
 * What each table type is worth: the extra income it gives a table over time,
 * measured by scoring the same shuffled decks with and without it.
 *
 *   npx tsx scripts/sim-types.ts [decks=60000] [save.json]
 *
 * The optional save (sim-campaign's SAVE=) supplies hand upgrades and
 * achievements; without it every table is as on a brand new game. The rare
 * types need a lot of decks before their numbers settle.
 */
import './sim-shim';
import { readFileSync } from 'node:fs';
import { CASINO_BONUSES, CASINO_BONUS_IDS } from '../src/game/casinos';
import { BOOST_HANDS } from '../src/game/boosts';
import { ShuffleEngine } from '../src/game/shuffle';
import { PAYOUT_LEVELS } from '../src/game/tables';
import { GameState, type TableDoubler } from '../src/game/state';

const DECKS = Number(process.argv[2] ?? 60_000) || 60_000;
const st = new GameState();
if (process.argv[3]) st.loadFromJSON(JSON.parse(readFileSync(process.argv[3], 'utf8')).snap);
const eng = new ShuffleEngine(st) as unknown as { _detectOptions(c: unknown, t: unknown, combo: number): object; _tickContext(): unknown };
const t = st.tables[0]!;
const deck = t.lines[0]!.deck;

const SETUPS: [string, number, TableDoubler | null][] = [
  ['2 hands', 1, null], ['6 hands', 5, null],
  ['6, Flush x2', 5, 'Flush'], ['6, Straight x2', 5, 'Straight'], ['6, Full H. x2', 5, 'Full House'],
];
const rows: Record<string, string[]> = {};
for (const [, multiHand, doubler] of SETUPS) {
  t.multiHand = multiHand; t.doubler = doubler; t.doublerLevel = doubler ? PAYOUT_LEVELS : 0;
  const ctx = eng._tickContext();
  const opts = (charms: typeof t.charms): object => { t.charms = charms; return eng._detectOptions(ctx, t, 1); };
  // A level comes with every upgrade; compare against the level alone.
  const plain = opts([]);
  const typed = CASINO_BONUS_IDS.map((id) => ({ id, o: { ...opts([id]), globalMultiplier: (plain as { globalMultiplier: number }).globalMultiplier }, sum: 0 }));
  let base = 0;
  const share: Record<string, number> = {};
  for (let i = 0; i < DECKS; i++) {
    deck.shuffle();
    const out = st.handDetector.detect(deck.cards, plain);
    base += out.totalScore;
    for (const h of out.hands) share[h.type] = (share[h.type] ?? 0) + h.score;
    for (const x of typed) x.sum += st.handDetector.detect(deck.cards, x.o).totalScore;
  }
  for (const x of typed) (rows[x.id] ??= []).push(`+${((x.sum / base - 1) * 100).toFixed(0)}%`);
  console.log(`${multiHand + 1} hands, ×2 ${doubler ?? 'none'}: ` + BOOST_HANDS.map((h) => `${h} ${((share[h] ?? 0) / base * 100).toFixed(1)}%`).join(' · '));
}
console.log(`\n${'type'.padEnd(18)}${'pays'.padEnd(9)}${SETUPS.map((s) => s[0].padStart(15)).join('')}`);
for (const [id, cells] of Object.entries(rows)) {
  const d = CASINO_BONUSES[id as keyof typeof CASINO_BONUSES];
  console.log(`${d.target.padEnd(18)}${`×${1 + d.value}`.padEnd(9)}${cells.map((c) => c.padStart(15)).join('')}`);
}
