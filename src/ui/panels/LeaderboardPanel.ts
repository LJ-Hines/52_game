/**
 * Leaderboard panel: online boards shared by every player (see
 * game/onlineLeaderboard.ts), in the signs-and-lines frame the Shop has
 * (ui/storefront.ts). A sign each for:
 *   EARNINGS, UNIQUE  the top three on a stage (ui/WinnersStage.ts), places
 *                     4 to 20, and a box of the player's own that says how far
 *                     it is to the next place, wherever they are on the list
 *   OUR GOAL          everyone's unique shuffles added up
 *   ROAD TO 52!       how little of every possible deck that is
 *                     (ui/FactorialRoad.ts, phones: ui/FactorialClimb.ts)
 * and the weekly recap under them. Look: styles/fame.css.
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
import { liveRender, COMPACT_CARDS_MQ } from '../paneKit';
import { Storefront, storeSection } from '../storefront';
import { sectionPages } from '../sectionPages';
import { windowArt } from '../art/cardArt';
import { officeArt } from '../art/officeArt';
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

/** The signs down the side: a board each, our goal and the Road to 52!. */
const SLUGS = ['lb-lifetime', 'lb-unique', 'lb-goal', 'lb-road'] as const;
type Slug = (typeof SLUGS)[number];
const BOARD_OF: Partial<Record<Slug, OnlineBoard>> = { 'lb-lifetime': 'lifetime', 'lb-unique': 'unique' };
const TITLE: Record<Slug, string> = {
  'lb-lifetime': 'Lifetime earnings', 'lb-unique': 'Unique shuffles', 'lb-goal': 'Our shared goal', 'lb-road': 'The Road to 52!',
};

/** Players on a board. Anyone further down still has their own box. */
const SHOWN = 20;

type Status = 'loading' | 'ok' | 'error';

let pending: 'road' | 'ranks' | null = null;
/** Turns the tab while it's on show. */
let turnTo: ((which: 'road' | 'ranks') => void) | null = null;
/** Turn to the Road to 52! or the boards, now or the next time the tab opens. */
export function openBoard(which: 'road' | 'ranks'): void {
  if (turnTo) turnTo(which); else pending = which;
}

export function LeaderboardPanel({ state }: Deps): HTMLElement {
  let snap: OnlineSnapshot | null = cachedBoard();
  let status: Status = snap ? 'ok' : 'loading';

  const store = Storefront({
    id: 'leaderboard', cls: 'fx-pane leaderboard-view', title: 'LEADERBOARD', label: 'Boards',
    onOpen: () => view.refresh(true),
  });
  const { root, counter: host } = store;
  const slugFor = (which: 'road' | 'ranks'): Slug =>
    which === 'road' ? 'lb-road' : BOARD_OF[store.open() as Slug] ? store.open() as Slug : 'lb-lifetime';
  if (pending) store.startOn(slugFor(pending));
  pending = null;

  const phone = window.matchMedia(COMPACT_CARDS_MQ);
  const RECAP = 'WEEKLY RECAP';
  const recapBtn = h('button', {
    class: 'fx-store__sign fx-store__swap', type: 'button',
    onClick: async () => {
      recapBtn.disabled = true;
      try {
        await openWeeklyRecap(state);
      } catch {
        // Offline: say so on the button for a moment.
        recapBtn.lastChild!.textContent = 'CAN\'T REACH IT';
        await new Promise((done) => window.setTimeout(done, 2_500));
        recapBtn.lastChild!.textContent = RECAP;
      }
      recapBtn.disabled = false;
    },
  }, h('span', { class: 'fx-store__pic', aria: { hidden: 'true' } }, officeArt('recap')), h('b', {}, RECAP)) as HTMLButtonElement;

  /** Kept between redraws, with their rings of bulbs. */
  const stages: Stages = { fame: bulbStage(), pool: bulbStage('fx-shared__stage'), road: bulbStage('fx-trip__scene') };

  const me = (): string | null => myPublicId(state.profile.clientId);

  const view = liveRender({
    state, root, host,
    key: () => JSON.stringify([store.open(), status, snap?.at ?? 0, me(), phone.matches, state.profile.displayName]),
    render: () => {
      signs();
      requestAnimationFrame(() => pages.lay());
      // Every section has its place, so tours can find it; only the open one is filled.
      return SLUGS.map((slug) => storeSection({
        slug, title: TITLE[slug], open: slug === store.open(),
        body: slug === store.open() ? bodyOf(slug) : h('div', {}),
      }));
    },
    live: () => {
      // The totals count up as you play, like the one in the top bar.
      const total = snap ? sharedTotal(state)?.toLocaleString('en-US') : undefined;
      if (total) for (const el of host.querySelectorAll('.fx-pool__value')) if (el.textContent !== total) el.textContent = total;
    },
  });
  const pages = sectionPages(root, host, { items: '.fx-fame__stage, .fx-fame__list li', rows: true });

  function bodyOf(slug: Slug): HTMLElement {
    const board = BOARD_OF[slug];
    if (board) return boardBody(board, snap, status, me(), state, stages.fame);
    if (!snap) return waiting(status);
    return slug === 'lb-goal' ? goalBody(snap, me(), state, stages.pool) : roadBody(snap, me(), state, stages.road, !phone.matches);
  }

  function signs(): void {
    store.setSigns([
      { slug: 'lb-lifetime', name: 'EARNINGS', label: TITLE['lb-lifetime'], art: () => windowArt('money_bags', '$') },
      { slug: 'lb-unique', name: 'UNIQUE', label: TITLE['lb-unique'], art: () => windowArt('unique_finder', '♥') },
      { slug: 'lb-goal', name: 'OUR GOAL', art: () => [officeArt('team')] },
      { slug: 'lb-road', name: 'ROAD TO 52!', art: () => [officeArt('road')] },
    ], () => [recapBtn]);
  }

  const onPhone = (): void => view.refresh();
  phone.addEventListener('change', onPhone);
  const turn = (which: 'road' | 'ranks'): void => store.show(slugFor(which));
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
    pages.off();
    store.off();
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

/** Everyone's total and the next stop on the way, who found them, and your share. */
function goalBody(snap: OnlineSnapshot, myId: string | null, state: GameState, stage: Stage): HTMLElement {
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
      h('span', {}, h('i', {}, 'different '), `decks found by ${players} player${players === 1 ? '' : 's'}`)),
    h('div', { class: 'fx-shared__stops', style: { '--n': String(stops.length), '--at': `${(passed + pct) / stops.length * 100}%` } },
      ...stops.map((n) => h('span', { class: n <= last ? 'is-done' : n === next ? 'is-next' : '' },
        h('i', { aria: { hidden: 'true' } }, n <= last ? '✓' : ''), h('em', {}, milestoneShort(n))))),
    h('p', { class: 'fx-shared__next' }, `${milestoneShort(next - total)} more to reach ${milestoneName(next)}`));

  const mine = (state.home ?? state).shuffleArchive.uniqueCount;
  const list = sortedFor('unique', snap.players);
  const rank = myId ? list.findIndex((p) => p.id === myId) + 1 : 0;
  return h('div', { class: 'fx-fame fx-shared' }, stage.el, findersBox(snap, myId, total), youBox({
    rank: rank || null, name: state.profile.displayName, value: formatShort(mine),
    note: `${share(mine, total)} of all we've found`, part: total ? mine / total : 0,
  }));
}

/** "34%", "0.2%", "under 0.1%". */
function share(part: number, total: number): string {
  const pct = total > 0 ? Math.min(100, part / total * 100) : 0;
  return pct >= 10 ? `${Math.round(pct)}%` : pct >= .1 || !pct ? `${Number(pct.toFixed(1))}%` : 'under 0.1%';
}

/** The five who have put the most in. */
function findersBox(snap: OnlineSnapshot, myId: string | null, total: number): HTMLElement {
  return h('div', { class: 'fx-tagbox fx-finders' },
    boxTag('WHO FOUND THE MOST', 'small'),
    h('ol', {}, ...sortedFor('unique', snap.players).slice(0, 5).map((p) => h('li', {
      class: p.id === myId ? 'is-me' : '', style: { '--part': `${Math.min(1, total ? p.unique / total : 0) * 100}%` },
    }, h('span', {}, p.name + (p.id === myId ? ' (you)' : '')), h('em', {}, formatShort(p.unique)), h('b', {}, share(p.unique, total))))));
}

/** `wide`: PC, with the scene, the bar to scale and who found them. Phones get one page of stops. */
function roadBody(snap: OnlineSnapshot, myId: string | null, state: GameState, stage: Stage, wide: boolean): HTMLElement {
  const total = sharedTotal(state) ?? 0;
  return wide
    ? h('div', { class: 'fx-fame fx-trip' }, ...roadParts(total, stage), findersBox(snap, myId, total))
    : h('div', { class: 'fx-fame fx-climb' }, ...climbParts(total));
}

function boardBody(
  active: OnlineBoard, snap: OnlineSnapshot | null, status: Status, myId: string | null, state: GameState, stage: Stage,
): HTMLElement {
  if (!snap) {
    return status === 'loading'
      ? empty('LOADING', 'Fetching the board…')
      : empty('OFFLINE', 'Can\'t reach the online board right now. Your progress is saved and will post when you\'re back online.');
  }
  const list = sortedFor(active, snap.players);
  if (!list.length) return empty('NO ENTRIES YET', 'Play a few shuffles to put your name on the board.');
  const ranked = (p: OnlinePlayer): Ranked =>
    ({ name: p.name, value: formatValue(active, p[active]), me: !!myId && p.id === myId });
  stage.act.replaceChildren(...stageContents(list.slice(0, 3).map(ranked)));
  const rows = list.slice(3, SHOWN).map((p, i) => rankRow(ranked(p), i + 4));
  for (let n = rows.length + 4; n <= SHOWN; n++) rows.push(openRow(n));
  return h('div', { class: 'fx-fame' },
    stage.el,
    h('div', { class: 'fx-tagbox fx-fame__list' },
      boxTag(`PLACES 4 TO ${SHOWN}`, 'small'),
      h('ol', { class: 'fx-ranks', start: 4 }, ...rows)),
    myBox(active, list, myId, state));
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

function empty(title: string, text: string): HTMLElement {
  return h('div', { class: 'fx-shop__empty' }, h('b', {}, title), h('span', {}, text));
}

function formatValue(board: OnlineBoard, v: number): string {
  return board === 'lifetime' ? formatMoney(v) : formatShort(v);
}
