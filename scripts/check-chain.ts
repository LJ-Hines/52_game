/**
 * Chain Keeper checks: what counts as holding the shuffle chain at its cap,
 * when each tier lands and how much faster the chain grows.
 *
 *   npx tsx scripts/check-chain.ts
 */
import './sim-shim';
import { AchievementEngine } from '../src/game/achievementEngine';
import { atCap, chainAt, computeMultiplier, holdChain, slideChain, tickManualClick } from '../src/game/combo';
import { chainCap, chainSpeedOf } from '../src/game/comboLapse';
import { GameState } from '../src/game/state';

let bad = 0;
const ok = (what: string, pass: boolean, more: unknown = ''): void => { if (!pass) { bad++; console.log('FAIL', what, more); } };

const s = new GameState(); const c = s.combo; let now = 1e9;
const engine = new AchievementEngine(s);
Object.assign(c, { count: 0, lastClickAt: 0, slidAt: 0, held: 0, bestHold: 0 });
delete s.achievementTiers['chain_keeper']; s.achievementTiers['set_combo_king'] = 0; s.chipShop.comboInsurance = 0;
s.achievementTiers['combo_chainer'] = 4; c.bestChain = 250;
const speed = (): number => chainSpeedOf(s);
const click = (ms: number): number => { now += ms; slideChain(c, 1, chainCap(s), now, 3000, speed()); const m = tickManualClick(c, now, chainCap(s), speed()); engine.checkAll(); return m; };
const toCap = (): number => { let n = 0; while (!atCap(c, chainCap(s), speed()) && n < 1e5) { click(200); n++; } return n; };
const tier = (): number => s.achievementTiers['chain_keeper'] ?? 0;
const base = toCap(), cap = chainCap(s);
ok('keeper: normal speed first', base === chainAt(cap) && c.held === 0 && tier() === 0, [base, cap]);
for (let i = 0; i < 59; i++) click(1000);
ok('keeper: not at 59 s', tier() === 0 && c.held === 59_000, c);
click(4000); ok('keeper: a slide starts it over', c.held === 0 && c.bestHold === 59_000 && tier() === 0, c);
toCap(); for (let i = 0; i < 20; i++) click(1000);
now += 60_000; holdChain(c, now); ok('keeper: a pop-up does not count', (click(1000), c.held) === 21_000, c);
const pays: number[] = [];
for (let i = 0; i < 39; i++) pays.push(click(1000));
ok('keeper: tier 1 at 1 minute', tier() === 1 && speed() === 2, [tier(), c.held]);
for (let i = 0; i < 60; i++) pays.push(click(1000));
ok('keeper: tier 2 at 2 minutes', tier() === 2 && speed() === 4, tier());
for (let i = 0; i < 180; i++) pays.push(click(1000));
ok('keeper: tier 3 at 5 minutes', tier() === 3 && speed() === 8, tier());
ok('keeper: pay stays at the cap all along', pays.every((m) => m === cap), pays.find((m) => m !== cap));
for (const [k, sec] of [[0, 13], [3, 13]] as const) {
  Object.assign(c, { count: 9999, lastClickAt: 1e9, slidAt: 0 });
  slideChain(c, 1, 2, 1e9 + sec * 1000, 3000, 2 ** k);
  ok(`keeper: falls no faster at tier ${k}`, Math.abs(computeMultiplier(c.count, 2, 2 ** k) - 1.5) < 0.009, c.count);
}
c.count = 0; c.slidAt = 0; const fast = toCap();
ok('keeper: 8x as fast', fast === chainAt(cap, 8) && Math.abs(base / fast - 8) < 0.1, [base, fast]);
const back = new GameState(); back.loadFromJSON(JSON.parse(JSON.stringify(s.toJSON())));
ok('keeper: saved', back.combo.bestHold >= 300_000 && back.achievementTiers['chain_keeper'] === 3);
console.log(`chain to the cap x${cap}: ${[1, 2, 4, 8].map((x) => chainAt(cap, x)).join(' / ')} presses`);
console.log(bad ? `${bad} FAILED` : 'ALL OK');
process.exit(bad ? 1 : 0);
