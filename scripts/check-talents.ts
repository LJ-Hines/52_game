/**
 * Talent reset checks: refunds what was paid and never more, on new and older
 * saves, and leaves the run on the floor alone.
 *
 *   npx tsx scripts/check-talents.ts <save.json>   (a save with 12 tables, see sim-campaign's SAVE12)
 */
import './sim-shim';
import { readFileSync } from 'node:fs';
import { ANGEL_UPGRADES, talentsWorth } from '../src/game/angelPrestige';
import { currentOffer, startBonusRun } from '../src/game/bonusSession';
import { offeredGoals, offeredHandicaps, offeredRewards } from '../src/game/bonusRun';
import { Purchases } from '../src/game/purchase';
import { ShuffleEngine } from '../src/game/shuffle';
import { GameState } from '../src/game/state';

const raw = readFileSync(process.argv[2]!, 'utf8');
let bad = 0;
const ok = (what: string, pass: boolean, more: unknown = ''): void => { if (!pass) bad++; console.log(pass ? 'ok  ' : 'FAIL', what, pass ? '' : more); };
const load = (edit: (snap: any) => void = () => {}): { s: GameState; p: Purchases } => {
  const snap = JSON.parse(raw); edit(snap);
  const s = new GameState(); s.loadFromJSON(snap);
  return { s, p: new Purchases(s) };
};
const again = (s: GameState): { s: GameState; p: Purchases } => { const t = new GameState(); t.loadFromJSON(JSON.parse(JSON.stringify(s.toJSON()))); return { s: t, p: new Purchases(t) }; };
/** Learn whatever is affordable until nothing is. */
const learn = (p: Purchases): void => { while (Object.keys(ANGEL_UPGRADES).some((id) => p.buyAngelUpgrade(id))) { /* again */ } };
const bank = (snap: any, n: number): void => { snap.angel = { angelsBanked: n, angelsLifetime: n, levels: {}, talentsPaid: 0, cashOuts: 9 }; };

{ // Everything learned, reset with an empty bank, learned again.
  const { s, p } = load((x) => bank(x, 251)); learn(p);
  ok('whole ledger costs 251 and empties the bank', s.angel.angelsBanked === 0 && s.angel.talentsPaid === 251 && talentsWorth(s.angel.levels) === 251, s.angel);
  const floor = JSON.stringify(s.tables.map((t) => [t.id, t.lines.length, t.charms]));
  const saved = again(s);
  ok('reset works with 0 in the bank, after a save and load', saved.p.resetTalents() && saved.s.angel.angelsBanked === 250 && Object.keys(saved.s.angel.levels).length === 0, saved.s.angel);
  ok('platinum ever earned is untouched', saved.s.angel.angelsLifetime === 251);
  ok('all 12 tables stay as they are', JSON.stringify(saved.s.tables.map((t) => [t.id, t.lines.length, t.charms])) === floor && saved.s.tables.length === 12);
  ok('and after another load', again(saved.s).s.tables.length === 12);
  ok('no more tables can be bought meanwhile', !saved.p.canBuyTable().ok);
  new ShuffleEngine(saved.s).shuffleAll();
  ok('no second reset for nothing', !saved.p.resetTalents());
  for (let i = 0; i < 3; i++) saved.p.buyAngelUpgrade('more_tables');
  ok('all of More Tables can be bought back at once', saved.s.tableCap === 12, saved.s.angel);
}
{ // Many resets only ever lose the fee.
  const { s, p } = load((x) => bank(x, 60));
  for (let i = 0; i < 10; i++) { learn(p); p.resetTalents(); }
  ok('ten resets cost ten', s.angel.angelsBanked === 50, s.angel);
}
for (const [what, angel, refund] of [
  ['older save, all paid', { angelsBanked: 2, angelsLifetime: 7, levels: { more_tables: 3 } }, 5],
  ['older save, talents given free', { angelsBanked: 5, angelsLifetime: 5, levels: { more_tables: 3, table_upgrades: 1 } }, 0],
  ['older save, Comps & Draws 6 to 8 at 1 each', { angelsBanked: 0, angelsLifetime: 5 + 11 + 1 + 29 + 3, levels: { more_tables: 3, house_edge: 5, velocity: 1, marketing: 8 } }, 49],
  ['older save, 3 chips spent doubling time away', { angelsBanked: 1, angelsLifetime: 9, levels: { more_tables: 3 } }, 5],
] as const) {
  const { s, p } = load((x) => { x.angel = { ...angel, levels: { ...angel.levels }, cashOuts: 5 }; });
  ok(`${what}: refund ${refund}`, p.canResetTalents().refund === refund, p.canResetTalents());
  const had = s.angel.angelsBanked;
  ok('  …and the bank adds up', p.resetTalents() ? s.angel.angelsBanked === had + refund - 1 && s.angel.angelsBanked < s.angel.angelsLifetime : refund <= 1, s.angel);
}
{ // One chip spent: the fee would eat it.
  const { s, p } = load((x) => bank(x, 1)); learn(p);
  ok('not offered for a single chip', !p.canResetTalents().ok && !p.resetTalents() && s.angel.levels.more_tables === 1);
}
{ // Bonus run.
  const { s, p } = load((x) => bank(x, 60)); learn(p); s.bonus.open = true; s.trials.active = null;
  const o = currentOffer(s); const boost = o.boosts[0]!; const handicap = offeredHandicaps(o, boost)[0]!; const goal = offeredGoals(o, handicap, boost)[0]!;
  startBonusRun(s, { boost, handicap, goal, reward: offeredRewards(o, goal, s.bonus)[0]! }, 1e12);
  ok('blocked in a bonus run', !!s.bonusRun && !p.resetTalents());
}
console.log(bad ? `${bad} FAILED` : 'ALL OK');
process.exit(bad ? 1 : 0);
