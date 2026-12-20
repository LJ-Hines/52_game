/**
 * Challenge goal check — how much each Challenge would earn in its
 * 3 minutes at different points of a first run (eager bot from
 * sim-economy), next to each tier's goal.
 *
 *   npm run sim:challenges            # checkpoints up to 72h
 *   npm run sim:challenges -- 24      # up to 24h
 *
 * For each checkpoint the bot's state is copied (save → load) and each
 * challenge is switched on in the copy. Auto-Shuffle runs at its real
 * speed; Hands Only assumes MANUAL_CPS clicks a second instead.
 * A sample of real shuffles is run and scaled up to 3 minutes. Rush Hour
 * isn't counted (the bot never keeps the game open).
 */
import './sim-shim';
import { GameState } from '../src/game/state';
import { ShuffleEngine } from '../src/game/shuffle';
import { simulate } from './sim-economy';
import { TRIALS, TRIAL_IDS, TRIAL_MS, startTrial, type TrialId } from '../src/game/trials';
import { autoIntervalMs } from '../src/game/trials';

const MANUAL_CPS = 5;
const SAMPLE_TICKS = 40;

const fmt = (n: number): string => {
  const a = Math.abs(n);
  for (const [v, s] of [[1e15, 'Q'], [1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']] as [number, string][]) {
    if (a >= v) return `$${(n / v).toFixed(1)}${s}`;
  }
  return `$${Math.round(n)}`;
};

function clone(st: GameState): GameState {
  const c = new GameState();
  c.loadFromJSON(JSON.parse(JSON.stringify(st.toJSON())));
  return c;
}

/** Cash a 3-minute window earns (no challenge when id is null). */
function threeMinutes(st: GameState, id: TrialId | null): number {
  const c = clone(st);
  c.cash = 0;
  const eng = new ShuffleEngine(c);
  // Goals out of reach in the copy, so the challenge keeps running for the
  // whole sample (hitting the goal would end it).
  const goals = id ? TRIALS[id].goals : [];
  if (id) { c.trials.active = null; c.trials.done[id] = 0; TRIALS[id].goals = [Infinity]; startTrial(c, id); }
  // Skeleton Crew: the player sits at their best table.
  if (id === 'skeleton_crew') {
    const best = c.tables.slice().sort((a, b) => b.bestShuffleGain - a.bestShuffleGain)[0];
    if (best) { c.activeTableId = best.id; c.floorOpenTableId = null; }
  }
  const manual = id === 'hands_only' || !c.shop.autoShuffleUnlocked;
  const perSec = manual ? MANUAL_CPS : 1000 / autoIntervalMs(c);
  // Shuffle payouts only (mission rewards and bounties left out).
  let won = 0;
  for (let i = 0; i < SAMPLE_TICKS; i++) {
    eng.shuffleAll({ silent: true, manual });
    for (const t of c.tables) won += t.lastShuffleGain;
  }
  if (id) TRIALS[id].goals = goals;
  const per = won / SAMPLE_TICKS;
  return per * perSec * (TRIAL_MS / 1000);
}

const maxH = Number(process.argv[2] ?? 72) || 72;
const hours = [0.25, 0.5, 1, 2, 4, 8, 16, 24, 48, 72].filter((h) => h <= maxH);
const eager = { name: 'eager', upgradeTables: true, buyTables: true, tablesFirst: true };

console.log('Goals: ' + TRIAL_IDS.map((id) => `${TRIALS[id].name} ${TRIALS[id].goals.map(fmt).join('/')}`).join(' · '));
console.log('hours   normal     ' + TRIAL_IDS.map((id) => TRIALS[id].name.padEnd(20)).join(''));
for (const h of hours) {
  const st = simulate(eager, h, true).state as GameState;
  const base = threeMinutes(st, null);
  const cells = TRIAL_IDS.map((id) => {
    const v = threeMinutes(st, id);
    const tiers = TRIALS[id].goals.filter((g) => v >= g).length;
    return `${fmt(v).padStart(8)} ${'*'.repeat(tiers).padEnd(3)} ${(v / Math.max(1, base) * 100).toFixed(0).padStart(4)}%  `;
  });
  console.log(`${String(h).padStart(5)}h  ${fmt(base).padStart(8)}   ${cells.join('')}`);
}
console.log('(* = tiers that score beats; % = share of a normal 3 minutes)');
