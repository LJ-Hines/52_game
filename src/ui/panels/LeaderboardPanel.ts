/**
 * Leaderboard panel — "Hall of Fame". Online boards shared by every
 * player (see game/onlineLeaderboard.ts): lifetime earnings, lifetime
 * shuffles and unique shuffles, plus the shared shuffle pool (everyone's
 * unique shuffles added up). A podium for the top three, then ranks 4–50,
 * with the player's row highlighted (and shown under the list if they're
 * further down).
 */

import { GameState } from '../../game/state';
import {
  fetchBoard,
  cachedBoard,
  submitScores,
  sortedFor,
  myPublicId,
  canSubmit,
  type OnlineBoard,
  type OnlinePlayer,
  type OnlineSnapshot,
} from '../../game/onlineLeaderboard';
import { milestones, milestoneName, POOL_FIRST } from '../../game/milestones';
import { h } from '../../utils/dom';
import { PaneFront, shelf, segmented, liveRender } from '../paneKit';
import { phonePager } from '../phonePager';
import { formatMoney, formatShort } from '../../utils/format';

interface Deps {
  state: GameState;
}

const REFRESH_MS = 30_000;
/** 52! — the number of possible deck orders. */
const DECK_ORDERS = 8.065817517094388e67;

const BOARD_ORDER: OnlineBoard[] = ['lifetime', 'shuffles', 'unique'];

const BOARD_LABEL: Record<OnlineBoard, string> = {
  lifetime: 'Lifetime Earnings',
  shuffles: 'Lifetime Shuffles',
  unique: 'Unique Shuffles',
};

const BOARD_DESC: Record<OnlineBoard, string> = {
  lifetime: 'Total $ ever earned, across every cash-out.',
  shuffles: 'Every deck ever shuffled.',
  unique: 'Distinct deck orders each player has produced.',
};

type Status = 'loading' | 'ok' | 'error';

export function LeaderboardPanel({ state }: Deps): HTMLElement {
  let active: OnlineBoard = 'lifetime';
  let snap: OnlineSnapshot | null = cachedBoard();
  let status: Status = snap ? 'ok' : 'loading';

  const picker = segmented<OnlineBoard>('Board',
    BOARD_ORDER.map((k) => ({ id: k, label: BOARD_LABEL[k].toUpperCase() })),
    (k) => { active = k; view.refresh(true); pager.show('board'); });

  const front = PaneFront({
    theme: 'fame',
    title: 'HALL OF FAME',
    sub: canSubmit
      ? 'Online boards, shared by every player. Set your name in the Stats tab.'
      : 'Online boards (dev build: showing the live board, your scores are not posted).',
    purses: [
      { label: 'YOUR RANK', icon: '#', tone: 'red' },
      { label: 'YOUR SCORE', icon: '★', tone: 'gold' },
      { label: 'PLAYERS', icon: '♟', tone: 'silver' },
    ],
    tools: [picker.el],
  });
  const host = h('div', { class: 'fx-pane__host' });
  const root = h('div', { class: 'view fx-pane leaderboard-view' }, front.el, host);

  const me = (): string | null => myPublicId(state.profile.clientId);

  const view = liveRender({
    state, root, host,
    key: () => JSON.stringify([active, status, snap?.at ?? 0, me()]),
    render: () => [poolShelf(snap, status, state.shuffleArchive.uniqueCount), boardShelf(active, snap, status, me())],
    live: () => {
      const list = snap ? sortedFor(active, snap.players) : [];
      const id = me();
      const i = id ? list.findIndex((p) => p.id === id) : -1;
      front.setPurse(0, i >= 0 ? `#${i + 1}` : '—');
      front.setPurse(1, i >= 0 ? formatValue(active, list[i]![active]) : '—');
      front.setPurse(2, snap ? String(snap.totals.players) : '—');
      picker.sync(active);
    },
  });

  const pager = phonePager(root, {
    id: 'leaderboard',
    shelves: { board: ['♛', 'RANKINGS'], pool: ['◈', 'SHARED POOL'] },
    first: 'board',
  });

  let alive = true;
  const load = async (): Promise<void> => {
    try {
      // Post our latest numbers first so the board includes them.
      await submitScores(state, { force: true });
      snap = await fetchBoard();
      status = 'ok';
    } catch {
      status = snap ? 'ok' : 'error';
    }
    if (alive) view.refresh();
  };
  void load();
  const timer = window.setInterval(() => { void load(); }, REFRESH_MS);

  (root as { __cleanup?: () => void }).__cleanup = () => {
    alive = false;
    window.clearInterval(timer);
    view.off();
    pager.off();
  };
  return root;
}

function poolShelf(snap: OnlineSnapshot | null, status: Status, mine: number): HTMLElement {
  const total = snap?.totals.unique ?? 0;
  const body: Node[] = [];
  if (status === 'ok' && snap) {
    const goal = milestones(total, POOL_FIRST);
    body.push(h('div', { class: 'fx-pool' },
      h('b', { class: 'fx-pool__value' }, total.toLocaleString()),
      h('span', { class: 'fx-pool__label' },
        `unique shuffles from ${snap.totals.players} player${snap.totals.players === 1 ? '' : 's'}`),
      h('span', { class: 'fx-pool__odds' }, oddsLine(total)),
      h('span', { class: 'ms-bar', aria: { hidden: 'true' } }, h('i', { style: { width: `${goal.pct * 100}%` } })),
      h('span', { class: 'fx-pool__label' }, `Next milestone together: ${milestoneName(goal.next)}`),
      h('span', { class: 'fx-pool__odds' }, `You've found ${mine.toLocaleString('en-US')} of them.`),
    ));
  } else {
    body.push(h('div', { class: 'fx-pool' },
      h('span', { class: 'fx-pool__label' }, status === 'loading' ? 'Counting the pool…' : '—')));
  }
  return shelf({
    slug: 'fame',
    page: 'pool',
    title: 'Shared Shuffle Pool',
    blurb: 'Every player\'s unique shuffles added together. A deck has 52! possible orders, so the odds of two shuffles ever matching are effectively zero.',
    body,
    layout: 'free',
  });
}

/** "That's 1 in 6.7 × 10^60 of every possible deck." */
function oddsLine(total: number): string {
  if (total <= 0) return 'No shuffles in the pool yet.';
  const ratio = DECK_ORDERS / total;
  const exp = Math.floor(Math.log10(ratio));
  const mant = ratio / 10 ** exp;
  return `That's 1 in every ${mant.toFixed(1)} × 10^${exp} possible decks.`;
}

function boardShelf(active: OnlineBoard, snap: OnlineSnapshot | null, status: Status, myId: string | null): HTMLElement {
  const body: Node[] = [];
  const list = snap ? sortedFor(active, snap.players) : [];
  if (status === 'loading' && !snap) {
    body.push(empty('LOADING', 'Fetching the board…'));
  } else if (status === 'error' && !snap) {
    body.push(empty('OFFLINE', 'Can\'t reach the online board right now. Your progress is saved and will post when you\'re back online.'));
  } else if (!list.length) {
    body.push(empty('NO ENTRIES YET', 'Play a few shuffles to put your name on the board.'));
  } else {
    const isMe = (p: OnlinePlayer): boolean => !!myId && p.id === myId;
    const podium = list.slice(0, 3);
    const rest = list.slice(3, 50);
    body.push(h('div', { class: 'fx-podium' },
      ...podium.map((p, i) => h('div', {
        class: `fx-podium__step fx-podium__step--${i + 1}${isMe(p) ? ' is-me' : ''}`,
      },
        h('span', { class: 'fx-podium__medal', aria: { hidden: 'true' } }, ['♛', '★', '✦'][i]),
        h('b', { class: 'fx-podium__name' }, p.name + (isMe(p) ? ' (YOU)' : '')),
        h('span', { class: 'fx-podium__value' }, formatValue(active, p[active])),
        h('span', { class: 'fx-podium__block' }, `#${i + 1}`),
      ))));
    const row = (p: OnlinePlayer, rank: number): HTMLElement =>
      h('li', { class: 'fx-ranks__row' + (isMe(p) ? ' is-me' : '') },
        h('span', { class: 'fx-ranks__pos' }, `#${rank}`),
        h('span', { class: 'fx-ranks__name' }, p.name + (isMe(p) ? ' (you)' : '')),
        h('span', { class: 'fx-ranks__val' }, formatValue(active, p[active])),
      );
    const rows = rest.map((p, i) => row(p, i + 4));
    const myIdx = myId ? list.findIndex((p) => p.id === myId) : -1;
    if (myIdx >= 50) rows.push(row(list[myIdx]!, myIdx + 1));
    if (rows.length) body.push(h('ol', { class: 'fx-ranks', start: 4 }, ...rows));
  }
  return shelf({ slug: 'fame', page: 'board', title: BOARD_LABEL[active], blurb: BOARD_DESC[active], body, layout: 'free' });
}

function empty(title: string, text: string): HTMLElement {
  return h('div', { class: 'fx-shop__empty' }, h('b', {}, title), h('span', {}, text));
}

function formatValue(board: OnlineBoard, v: number): string {
  return board === 'lifetime' ? formatMoney(v) : formatShort(v);
}
