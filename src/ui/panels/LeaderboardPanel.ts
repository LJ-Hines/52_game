/**
 * Leaderboard panel — "Hall of Fame". Online boards shared by every
 * player (see game/onlineLeaderboard.ts): lifetime earnings and unique
 * shuffles, plus the shared shuffle pool (everyone's
 * unique shuffles added up). The top three stand on a stage
 * (ui/WinnersStage.ts) beside places 4–20, and a box of the player's own says
 * how far it is to the next place, wherever they are on the list. A third
 * tab, the Road to 52!, shows how little of every possible deck all of that
 * adds up to (ui/FactorialRoad.ts).
 *
 * PC: all of it on one screen. Phones: our shared goal (the pool) and the
 * road are pages of their own, and every page fills the screen.
 */

import { GameState } from '../../game/state';
import {
  BOARD_GAP_MS,
  fetchBoard,
  cachedBoard,
  submitScores,
  sharedTotal,
  sortedFor,
  myPublicId,
  canSubmit,
  type OnlineBoard,
  type OnlinePlayer,
  type OnlineSnapshot,
} from '../../game/onlineLeaderboard';
import { poolMilestones, poolStops, milestoneName, milestoneShort } from '../../game/milestones';
import { h } from '../../utils/dom';
import { shelf, segmented, liveRender, COMPACT_CARDS_MQ } from '../paneKit';
import { phonePager } from '../phonePager';
import { roadParts } from '../FactorialRoad';
import { climbParts } from '../FactorialClimb';
import { rankRow, type Ranked } from '../podium';
import { beams, bulbStage, stageContents, youBox } from '../WinnersStage';
import { boxTag } from '../tagBox';
import { openWeeklyRecap } from '../WeeklyRecap';
import { formatMoney, formatShort } from '../../utils/format';

interface Deps {
  state: GameState;
}

/** How often an open board reads itself again. Players' scores arrive no faster. */
const REFRESH_MS = 10 * 60_000;
/** After it couldn't be read. */
const RETRY_MS = 60_000;

const BOARD_ORDER: OnlineBoard[] = ['lifetime', 'unique'];

/** What the tabs pick between: a board, or the Road to 52!. */
type Tab = OnlineBoard | 'road';

const BOARD_LABEL: Record<OnlineBoard, string> = {
  lifetime: 'Lifetime Earnings',
  unique: 'Unique Shuffles',
};

/** All three buttons share one line on a phone. */
const BOARD_SHORT: Record<OnlineBoard, string> = { lifetime: 'EARNINGS', unique: 'UNIQUE' };

/** Players on a board. Anyone further down still has their own box. */
const SHOWN = 20;

type Status = 'loading' | 'ok' | 'error';

let openRoad = false;
/** Turns the tab while it's on show. */
let turnTo: ((road: boolean) => void) | null = null;
/** Turn to the Road to 52! or the boards, now or the next time the tab opens. */
export function openBoard(which: 'road' | 'ranks'): void {
  if (turnTo) turnTo(which === 'road'); else openRoad = which === 'road';
}

export function LeaderboardPanel({ state }: Deps): HTMLElement {
  let active: OnlineBoard = 'lifetime';
  /** On PC the road takes the boards' place; on phones it is a page of its own
   *  in the bar at the bottom, so its button up here is hidden (CSS). */
  let onRoad = openRoad;
  openRoad = false;
  let snap: OnlineSnapshot | null = cachedBoard();
  let status: Status = snap ? 'ok' : 'loading';

  const picker = segmented<Tab>('Board',
    [...BOARD_ORDER.map((k) => ({ id: k, label: BOARD_LABEL[k].toUpperCase() })), { id: 'road', label: 'ROAD TO 52!' }],
    (k) => {
      if (k !== 'road') active = k;
      turn(k === 'road');
    });
  const turn = (road: boolean): void => {
    onRoad = road;
    view.refresh(true);
    pager.show(road ? 'road' : 'board');
  };

  const phone = window.matchMedia(COMPACT_CARDS_MQ);
  const RECAP = [h('span', {}, '♛ '), 'WEEKLY', h('span', {}, ' RECAP')];
  const recapBtn = h('button', {
    class: 'fx-front__filter fx-front__recap', type: 'button',
    onClick: async () => {
      recapBtn.disabled = true;
      try {
        await openWeeklyRecap(state);
      } catch {
        // Offline: say so on the button for a moment.
        recapBtn.textContent = 'CAN\'T REACH IT';
        await new Promise((done) => window.setTimeout(done, 2_500));
        recapBtn.replaceChildren(...RECAP);
      }
      recapBtn.disabled = false;
    },
  }, ...RECAP) as HTMLButtonElement;

  const host = h('div', { class: 'fx-pane__host' });
  const root = h('div', { class: 'view fx-pane leaderboard-view' },
    h('header', { class: 'fx-front fx-front--fame' }, h('div', { class: 'fx-front__bar' }, picker.el, recapBtn)),
    host);
  /** Kept between redraws, with their rings of bulbs. */
  const stages: Stages = { fame: bulbStage(), pool: bulbStage('fx-shared__stage fx-part'), road: bulbStage('fx-trip__scene fx-part') };

  const me = (): string | null => myPublicId(state.profile.clientId);

  const view = liveRender({
    state, root, host,
    key: () => JSON.stringify([active, status, snap?.at ?? 0, me(), phone.matches, state.profile.displayName]),
    render: () => [
      boardShelf(active, snap, status, me(), state, stages.fame, !phone.matches),
      poolShelf(snap, status, me(), state, stages.pool),
      roadShelf(snap, status, me(), state, stages.road, !phone.matches),
    ],
    live: () => {
      // The totals count up as you play, like the one in the top bar.
      const total = snap ? sharedTotal(state)?.toLocaleString('en-US') : undefined;
      if (total) for (const el of host.querySelectorAll('.fx-pool__value')) if (el.textContent !== total) el.textContent = total;
      root.classList.toggle('is-road', onRoad);
      picker.sync(onRoad && !phone.matches ? 'road' : active, phone.matches ? BOARD_SHORT : undefined);
    },
  });

  const pager = phonePager(root, {
    id: 'leaderboard',
    shelves: { board: ['♛', 'RANKINGS'], pool: ['◈', 'OUR GOAL'], road: ['♠', 'ROAD TO 52!'] },
    first: 'board',
  });
  const onPhone = (): void => view.refresh();
  phone.addEventListener('change', onPhone);
  if (onRoad) pager.show('road');
  turnTo = turn;

  let alive = true;
  let loadedAt = 0;
  const load = async (): Promise<void> => {
    loadedAt = Date.now();
    try {
      // Post our latest numbers first so the board includes them.
      await submitScores(state, { gapMs: BOARD_GAP_MS });
      snap = await fetchBoard();
      status = 'ok';
    } catch {
      status = snap ? 'ok' : 'error';
    }
    if (alive) view.refresh();
  };
  void load();
  const timer = window.setInterval(() => {
    if (document.hidden) return;
    if (status !== 'ok' || Date.now() - loadedAt >= REFRESH_MS) void load();
  }, RETRY_MS);

  (root as { __cleanup?: () => void }).__cleanup = () => {
    alive = false;
    if (turnTo === turn) turnTo = null;
    window.clearInterval(timer);
    view.off();
    for (const s of Object.values(stages)) s.off();
    phone.removeEventListener('change', onPhone);
    pager.off();
  };
  return root;
}

type Stage = ReturnType<typeof bulbStage>;
type Stages = Record<'fame' | 'pool' | 'road', Stage>;

/** Nothing to show yet, or no way to reach the board. */
function waiting(status: Status): HTMLElement {
  return status === 'loading'
    ? empty('LOADING', 'Counting everyone\'s shuffles…')
    : empty('OFFLINE', 'Can\'t reach the online board right now. Your shuffles still count, and go up when you\'re back online.');
}

/** Phones: everyone's total and the next stop on the way, who found them, and your share. */
function poolShelf(snap: OnlineSnapshot | null, status: Status, myId: string | null, state: GameState, stage: Stage): HTMLElement {
  const title = 'Our Shared Goal';
  if (!snap) return shelf({ slug: 'fame', page: 'pool', title, body: waiting(status), layout: 'free' });
  const total = sharedTotal(state) ?? 0;
  const { last, next, pct } = poolMilestones(total);
  const stops = poolStops(total);
  const passed = stops.filter((n) => n <= last).length;
  const players = snap.totals.players;
  stage.act.replaceChildren(
    beams(),
    h('h2', { class: 'fx-fame__title' }, 'ALL OF US, TOGETHER'),
    h('div', { class: 'fx-shared__count' },
      h('b', { class: 'fx-pool__value', style: { '--chars': String(total.toLocaleString('en-US').length) } }, total.toLocaleString('en-US')),
      h('span', {}, `different decks found by ${players} player${players === 1 ? '' : 's'}`)),
    h('div', { class: 'fx-shared__stops', style: { '--n': String(stops.length), '--at': `${(passed + pct) / stops.length * 100}%` } },
      ...stops.map((n) => h('span', { class: n <= last ? 'is-done' : n === next ? 'is-next' : '' },
        h('i', { aria: { hidden: 'true' } }, n <= last ? '✓' : ''), h('em', {}, milestoneShort(n))))),
    h('p', { class: 'fx-shared__next' }, `${milestoneShort(next - total)} more to reach ${milestoneName(next)}`));

  const mine = (state.home ?? state).shuffleArchive.uniqueCount;
  const list = sortedFor('unique', snap.players);
  const rank = myId ? list.findIndex((p) => p.id === myId) + 1 : 0;
  return shelf({
    slug: 'fame', page: 'pool', title, layout: 'free',
    body: h('div', { class: 'fx-fame fx-fill fx-shared' }, stage.el, findersBox(snap, myId, total), youBox({
      rank: rank || null, name: state.profile.displayName, value: formatShort(mine),
      note: `${share(mine, total)} of all we've found`, part: total ? mine / total : 0,
    })),
  });
}

/** "34%", "0.2%", "under 0.1%". */
function share(part: number, total: number): string {
  const pct = total > 0 ? Math.min(100, part / total * 100) : 0;
  return pct >= 10 ? `${Math.round(pct)}%` : pct >= .1 || !pct ? `${Number(pct.toFixed(1))}%` : 'under 0.1%';
}

/** The five who have put the most in. */
function findersBox(snap: OnlineSnapshot, myId: string | null, total: number): HTMLElement {
  return h('div', { class: 'fx-tagbox fx-finders fx-part' },
    boxTag('WHO FOUND THE MOST', 'small'),
    h('ol', {}, ...sortedFor('unique', snap.players).slice(0, 5).map((p) => h('li', {
      class: p.id === myId ? 'is-me' : '', style: { '--part': `${Math.min(1, total ? p.unique / total : 0) * 100}%` },
    }, h('span', {}, p.name + (p.id === myId ? ' (you)' : '')), h('em', {}, formatShort(p.unique)), h('b', {}, share(p.unique, total))))));
}

/** `wide`: PC, with the scene, the bar to scale and who found them. Phones get one page of stops. */
function roadShelf(snap: OnlineSnapshot | null, status: Status, myId: string | null, state: GameState, stage: Stage, wide: boolean): HTMLElement {
  const total = snap ? sharedTotal(state) ?? 0 : 0;
  return shelf({
    slug: 'fame', page: 'road', title: 'The Road to 52!', layout: 'free',
    body: snap
      ? wide
        ? h('div', { class: 'fx-fame fx-trip' }, ...roadParts(total, stage), findersBox(snap, myId, total))
        : h('div', { class: 'fx-fame fx-fill fx-climb' }, ...climbParts(total))
      : waiting(status),
  });
}

/** `wide`: PC, where the pool sits under your box. */
function boardShelf(
  active: OnlineBoard, snap: OnlineSnapshot | null, status: Status, myId: string | null,
  state: GameState, stage: Stage, wide: boolean,
): HTMLElement {
  const list = snap ? sortedFor(active, snap.players) : [];
  let body: Node;
  if (!snap) {
    body = status === 'loading'
      ? empty('LOADING', 'Fetching the board…')
      : empty('OFFLINE', 'Can\'t reach the online board right now. Your progress is saved and will post when you\'re back online.');
  } else if (!list.length) {
    body = empty('NO ENTRIES YET', 'Play a few shuffles to put your name on the board.');
  } else {
    const ranked = (p: OnlinePlayer): Ranked =>
      ({ name: p.name, value: formatValue(active, p[active]), me: !!myId && p.id === myId });
    stage.act.replaceChildren(...stageContents(list.slice(0, 3).map(ranked)));
    const rows = list.slice(3, SHOWN).map((p, i) => rankRow(ranked(p), i + 4));
    for (let n = rows.length + 4; n <= SHOWN; n++) rows.push(openRow(n));
    body = h('div', { class: 'fx-fame fx-fill' },
      stage.el,
      rows.length ? h('div', { class: 'fx-tagbox fx-fame__list' },
        boxTag(`PLACES 4 TO ${SHOWN}`, 'small'),
        h('ol', { class: 'fx-ranks', start: 4 }, ...rows)) : null,
      myBox(active, list, myId, state),
      wide ? poolBox(snap, sharedTotal(state) ?? 0) : null);
  }
  return shelf({ slug: 'fame', page: 'board', title: BOARD_LABEL[active], body, layout: 'free' });
}

function openRow(rank: number): HTMLElement {
  return h('li', { class: 'fx-ranks__open' },
    h('span', { class: 'fx-ranks__pos' }, `#${rank}`), h('span', { class: 'fx-ranks__name' }, 'Open seat'));
}

/** Your place, and how far it is to the next one up. */
function myBox(active: OnlineBoard, list: OnlinePlayer[], myId: string | null, state: GameState): HTMLElement {
  const name = state.profile.displayName;
  const i = myId ? list.findIndex((p) => p.id === myId) : -1;
  if (i < 0) {
    return youBox({
      rank: null, name, value: '', part: 0,
      note: canSubmit ? 'Your first score goes up within 10 minutes.' : 'Test build: your scores aren\'t posted.',
    });
  }
  const mine = list[i]![active];
  const other = list[i === 0 ? 1 : i - 1];
  const gap = other ? formatValue(active, Math.abs(other[active] - mine)) : '';
  const even = other?.[active] === mine;
  return youBox({
    rank: i + 1, name, value: formatValue(active, mine),
    note: !other ? 'First on the board!'
      : even ? `Level with ${other.name}`
        : i === 0 ? `${gap} ahead of ${other.name}` : `${gap} to pass ${other.name}`,
    part: i === 0 || !other ? 1 : mine / other[active],
  });
}

/** PC: everyone's total, small, beside the board. (Phones: the pool's own page.) */
function poolBox(snap: OnlineSnapshot, total: number): HTMLElement {
  const goal = poolMilestones(total);
  return h('div', { class: 'fx-tagbox fx-fame__pool' },
    boxTag('ALL OF US, TOGETHER', 'small'),
    h('div', {},
      h('b', { class: 'fx-pool__value' }, total.toLocaleString('en-US')),
      h('span', {}, `decks found by ${snap.totals.players} player${snap.totals.players === 1 ? '' : 's'}`)),
    h('i', { class: 'fx-fame__bar', aria: { hidden: 'true' } }, h('i', { style: { width: `${goal.pct * 100}%` } })),
    h('span', {}, `Next milestone: ${milestoneName(goal.next)}`));
}

function empty(title: string, text: string): HTMLElement {
  return h('div', { class: 'fx-shop__empty' }, h('b', {}, title), h('span', {}, text));
}

function formatValue(board: OnlineBoard, v: number): string {
  return board === 'lifetime' ? formatMoney(v) : formatShort(v);
}
