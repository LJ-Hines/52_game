/**
 * BonusPanel — "The Second Casino": Bonus Runs and the player's record at them.
 *
 *   Play          the four picks and PLAY, or the run under way
 *                 (ui/BonusRuns.ts)
 *   Your Record   runs completed, times, streaks
 *   Best Times    one box per goal: wins, fastest and average time
 *   Latest Runs   the last ten, newest first
 *
 * The tab opens with Bonus Runs (the 12th table, for good) and stays open
 * during a run. Numbers live in state.bonus.records (game/bonusRun.ts) and
 * only change when a run ends. Given up in the first five minutes, a run
 * doesn't count.
 */
import {
  BOOSTS, GOALS, GOAL_IDS, HANDICAPS, OFFER_KEEP_MS, REWARD, REWARDS, SIZE_NAME, goalText, recordTotals,
  type BonusEnd, type BonusLog, type GoalId,
} from '../../game/bonusRun';
import type { GameState } from '../../game/state';
import { h } from '../../utils/dom';
import { bonusKey, bonusShelf, clock } from '../BonusRuns';
import { PaneFront, liveRender, shelf } from '../paneKit';
import { phonePager } from '../phonePager';
import { boxTag, tagBox } from '../tagBox';

const NONE = '—';
const END: Record<BonusEnd, string> = { won: 'WON', lost: 'OUT OF TIME', quit: 'GAVE UP' };
const runs = (n: number): string => `${n.toLocaleString('en-US')} run${n === 1 ? '' : 's'}`;
/** "2h 10m", "14m" */
const span = (ms: number): string => {
  const m = Math.floor(ms / 60_000);
  return m >= 60 ? `${Math.floor(m / 60).toLocaleString('en-US')}h ${m % 60}m` : `${m}m`;
};

export function BonusPanel(state: GameState): HTMLElement {
  const front = PaneFront({
    theme: 'bonus',
    title: 'THE SECOND CASINO',
    sub: 'Bonus Runs: a fresh casino with a goal to reach. Win and the reward comes home with you. Lose and it costs nothing.',
    purses: [
      { label: 'COMPLETED', icon: '♜' },
      { label: 'FASTEST', icon: '⏱', tone: 'mint' },
      { label: 'WIN STREAK', icon: '★', tone: 'red' },
    ],
  });
  const host = h('div', { class: 'fx-pane__host' });
  // (A run starting or ending leaves this tab, so this never changes while it's open.)
  const root = h('div', { class: `view fx-pane view--bonus${state.bonusRun ? ' is-live' : ''}` }, front.el, host);

  function recordShelf(): HTMLElement {
    const b = state.bonus, rec = b.records;
    const { timed, averageMs, fastest, earlier } = recordTotals(b);
    const missed = b.played - b.won;
    const why = [rec.lost ? `${rec.lost} out of time` : '', rec.quit ? `${rec.quit} given up` : ''].filter(Boolean).join(' · ');
    return shelf({
      slug: 'record', title: 'Your Record', layout: 'free',
      blurb: `Kept for good. A run given up in the first ${OFFER_KEEP_MS / 60_000} minutes doesn't count.${earlier ? ` Times and streaks are new, so ${runs(earlier)} from before ${earlier === 1 ? 'isn\'t' : 'aren\'t'} in them.` : ''}${b.pay > 0 ? ` ♥ Regulars: every shuffle pays ${Math.round(b.pay * 100)}% more${b.pay >= REWARD.payMax ? ' (the most there is)' : ''}.` : ''}`,
      body: h('div', { class: 'fx-bonus__stats' },
        tagBox('COMPLETED', 'gold', h('b', {}, b.won.toLocaleString('en-US')), h('span', {}, b.played ? `of ${runs(b.played)} · ${Math.round((b.won / b.played) * 100)}%` : 'no runs yet')),
        tagBox('FASTEST', 'mint', h('b', {}, fastest ? clock(fastest.ms) : NONE), h('span', {}, fastest ? GOALS[fastest.goal].name : 'win a run to set it')),
        tagBox('AVERAGE', 'mint', h('b', {}, averageMs === null ? NONE : clock(averageMs)), h('span', {}, averageMs === null ? 'to complete a run' : `over ${timed.toLocaleString('en-US')} win${timed === 1 ? '' : 's'}`)),
        tagBox('WIN STREAK', 'red', h('b', {}, rec.streak.toLocaleString('en-US')), h('span', {}, `best ${rec.bestStreak.toLocaleString('en-US')} in a row`)),
        tagBox('TIME PLAYED', 'plum', h('b', {}, span(rec.playedMs)), h('span', {}, rec.longestMs ? `longest run ${clock(rec.longestMs)}` : 'in bonus runs')),
        tagBox('NOT COMPLETED', 'silver', h('b', {}, missed.toLocaleString('en-US')), h('span', {}, why || (missed ? 'before times were kept' : 'nothing lost')))),
    });
  }

  function goalBox(id: GoalId): HTMLElement {
    const g = GOALS[id], rec = state.bonus.records.goals[id];
    const best = rec?.best;
    return h('article', { class: `fx-bgoal fx-tagbox fx-tagbox--${best ? 'gold' : 'silver'}`, dataset: { id: `bgoal_${id}` } },
      boxTag(g.name, 'h4'),
      h('span', { class: 'fx-bonus__icon', aria: { hidden: 'true' } }, g.icon),
      h('b', { class: 'fx-bgoal__time' }, best ? clock(best.ms) : NONE),
      h('span', { class: 'fx-bgoal__won' }, rec ? `${rec.won} of ${rec.played} won` : 'Not played yet'),
      h('span', { class: 'fx-bgoal__more' }, ...(best
        ? [`Average ${clock(rec!.wonMs / rec!.won)}`, h('i', {}, ` · fastest with ${HANDICAPS[best.handicap].name}`)]
        : [`${SIZE_NAME[g.size]} · ${g.minutes ? `${g.minutes} minutes` : 'no time limit'}`])));
  }

  function logRow(r: BonusLog): HTMLElement {
    const day = new Date(r.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    return h('div', { class: `fx-blog__row is-${r.end}` },
      h('b', { class: 'fx-blog__end' }, END[r.end]),
      h('span', { class: 'fx-blog__goal' }, `${GOALS[r.goal].icon} ${goalText(r)}`),
      h('b', { class: 'fx-blog__time' }, clock(r.ms)),
      h('span', { class: 'fx-blog__terms' }, `${BOOSTS[r.boost].name} · ${HANDICAPS[r.handicap].name}${r.end === 'won' ? ` · won ${REWARDS[r.reward].name}` : ''}`),
      h('span', { class: 'fx-blog__day' }, day));
  }

  const view = liveRender({
    state, root, host,
    also: ['bonusRun', 'trial'],
    // (Records only move when a run ends, and every one of those has its time of day.)
    key: () => JSON.stringify([bonusKey(state), state.bonus.played, state.bonus.won, state.bonus.records.log[0]?.at]),
    render: () => {
      const { log, goals } = state.bonus.records;
      return [
        bonusShelf(state),
        recordShelf(),
        shelf({
          slug: 'goals', title: 'Best Times', layout: 'free',
          blurb: 'Your fastest win at each goal. How much a goal asks for changes with your casino and the handicap.',
          badge: `${GOAL_IDS.filter((id) => goals[id]?.won).length}/${GOAL_IDS.length} WON`,
          body: h('div', { class: 'fx-bgoals' }, ...GOAL_IDS.map(goalBox)),
        }),
        ...(log.length ? [shelf({
          slug: 'log', title: 'Latest Runs', layout: 'free',
          body: h('div', { class: 'fx-blog' }, ...log.map(logRow)),
        })] : []),
      ];
    },
    live: () => {
      const b = state.bonus, { fastest } = recordTotals(b);
      front.setPurse(0, b.won.toLocaleString('en-US'), `${runs(b.played)} played`);
      front.setPurse(1, fastest ? clock(fastest.ms) : NONE, fastest ? GOALS[fastest.goal].name : 'No win timed yet');
      front.setPurse(2, b.records.streak.toLocaleString('en-US'), `Best: ${b.records.bestStreak} in a row`);
    },
  });

  const pager = phonePager(root, {
    id: 'bonus',
    shelves: { bonus: ['♜', 'PLAY'], record: ['▤', 'RECORD'], goals: ['⏱', 'TIMES'], log: ['≡', 'LATEST'] },
  });
  (root as { __cleanup?: () => void }).__cleanup = () => { view.off(); pager.off(); };
  return root;
}
