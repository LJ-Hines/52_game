/**
 * DailyPanel — "The Daily Table": everything that is new each day or week.
 *
 *   Today's Push for 52!  three missions for 2× speed, from 12 tables
 *                         (ui/TodaysPush.ts)
 *   Missions              Daily Hands and Weekly Missions, from the first
 *                         Floor Manager on (ui/MissionsCard.ts)
 *   Wanted Today          52 hands to find before midnight, for one flat
 *                         reward, once Challenges are open (game/wanted.ts)
 *
 * The tab itself opens with the first of these (state.dailyUnlocked) and stays
 * through cash-outs. Nothing in here has to be started.
 */
import { missionEndsAt } from '../../game/dailyHands';
import { pushCount } from '../../game/dailyPush';
import type { GameState } from '../../game/state';
import { WANTED, WANTED_HANDS, wantedHands } from '../../game/wanted';
import { h } from '../../utils/dom';
import { formatMoney } from '../../utils/format';
import { handEl } from '../HandBrowser';
import { MissionsCard, missionsDone } from '../MissionsCard';
import { pushKey, pushShelf } from '../TodaysPush';
import { handColor } from '../handColors';
import { PaneFront, liveRender, shelf } from '../paneKit';
import { phonePager } from '../phonePager';
import { tagBox } from '../tagBox';

export function DailyPanel(state: GameState): HTMLElement {
  const front = PaneFront({
    theme: 'daily',
    title: 'THE DAILY TABLE',
    sub: 'Goals that change every day and every week. They count by themselves while you play, last through cash-outs, and a missed day costs you nothing.',
    purses: [
      { label: 'DONE TODAY', icon: '✓', tone: 'mint' },
      { label: 'THIS WEEK', icon: '★', tone: 'gold' },
      { label: 'NEW IN', icon: '☾', tone: 'blue' },
    ],
  });
  const host = h('div', { class: 'fx-pane__host' });
  const root = h('div', { class: 'view fx-pane view--daily' }, front.el, host);
  // Keeps itself up to date, so it is made once and put back on each redraw.
  const missions = MissionsCard(state);

  function missionsShelf(): HTMLElement {
    const day = missionsDone(state.daily), week = missionsDone(state.weekly);
    return shelf({
      slug: 'missions', title: 'Missions', layout: 'free',
      blurb: 'Three a day, new at midnight, and three tougher ones a week, new on Monday. Each pays cash when it is done.',
      badge: `${day.done + week.done}/${day.total + week.total} DONE`,
      body: missions,
    });
  }

  /** Today's WANTED board: how it's going, then a poster per hand. */
  function wantedShelf(): HTMLElement {
    const board = state.wanted!;
    const found = new Set(board.found);
    return shelf({
      slug: 'wanted', title: 'Wanted Today', layout: 'free',
      blurb: `Find all ${WANTED_HANDS} before midnight. They count by themselves on any table, scored or not. Tomorrow brings a new board.`,
      badge: `${found.size}/${WANTED_HANDS} FOUND`,
      body: [
        h('div', { class: 'fx-wanted__top' },
          tagBox('FOUND', 'gold',
            h('b', {}, `${found.size} of ${WANTED_HANDS}`),
            h('span', { class: 'fx-prod__meter-bar' }, h('span', { class: 'fx-prod__meter-fill', style: { width: `${Math.floor((found.size / WANTED_HANDS) * 100)}%` } }))),
          tagBox('REWARD', 'green', h('b', {}, formatMoney(WANTED.reward)), h('span', {}, board.paid ? 'Paid. Well hunted!' : 'for finding them all')),
          tagBox('TIME LEFT', 'plum', h('b', { dataset: { wantedClock: '1' } }, ''), h('span', {}, 'new board at midnight'))),
        h('div', { class: 'fx-wanted' }, ...wantedHands(board.day).map((w) => {
          const got = found.has(w.index);
          return h('div', {
            class: `fx-wanted__poster${got ? ' is-found' : ' is-missing'}`, style: { '--acc': handColor(w.type) },
          }, h('small', {}, w.type.toUpperCase()), handEl(w.index), got ? h('span', { class: 'fx-wanted__stamp' }, 'FOUND') : null);
        })),
      ],
    });
  }

  /** "5h 12m" until midnight. */
  const untilNew = (): string => {
    const min = Math.max(1, Math.ceil((missionEndsAt('daily') - Date.now()) / 60_000));
    return min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min}m`;
  };

  const view = liveRender({
    state, root, host,
    also: ['push', 'wanted', 'dailyComplete'],
    key: () => JSON.stringify([
      pushKey(state), state.wanted && [state.wanted.day, state.wanted.found.length, state.wanted.paid],
      state.missionsUnlocked && [missionsDone(state.daily), missionsDone(state.weekly)],
    ]),
    render: () => [
      ...(state.push.open ? [pushShelf(state)] : []),
      ...(state.missionsUnlocked ? [missionsShelf()] : []),
      ...(state.wanted ? [wantedShelf()] : []),
    ],
    live: () => {
      const day = missionsDone(state.daily), week = missionsDone(state.weekly);
      const push = state.push.open ? { done: pushCount(state), total: state.push.missions.length } : { done: 0, total: 0 };
      front.setPurse(0, `${day.done + push.done}/${day.total + push.total}`, state.push.open ? 'Daily Hands and Today\'s Push' : 'Daily Hands');
      front.setPurse(1, `${week.done}/${week.total}`, 'Weekly Missions');
      const time = untilNew();
      front.setPurse(2, time, 'New goals at midnight');
      const clock = host.querySelector<HTMLElement>('[data-wanted-clock]');
      if (clock && clock.textContent !== time) clock.textContent = time;
    },
  });

  const pager = phonePager(root, {
    id: 'daily',
    shelves: { push: ['★', 'PUSH'], missions: ['✓', 'MISSIONS'], wanted: ['!', 'WANTED'] },
  });
  (root as { __cleanup?: () => void }).__cleanup = () => { view.off(); pager.off(); };
  return root;
}
