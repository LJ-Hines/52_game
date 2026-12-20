/**
 * Leaderboard panel — "Hall of Fame". Local-only for now: a podium for
 * the top three on the selected board, then ranks 4–50, with the
 * player's row highlighted.
 */

import { GameState } from '../../game/state';
import {
  loadStore,
  BOARD_LABELS,
  type LeaderboardKind,
} from '../../game/localLeaderboard';
import { h } from '../../utils/dom';
import { PaneFront, shelf, segmented, liveRender } from '../paneKit';
import { formatMoney, formatShort } from '../../utils/format';

interface Deps {
  state: GameState;
}

const BOARD_ORDER: LeaderboardKind[] = [
  'lifetime',
  'unique_shuffles',
  'best_single',
  'best_combo',
  'speed_to_million',
];

const BOARD_DESC: Record<LeaderboardKind, string> = {
  lifetime: 'Total $ ever earned across all runs.',
  unique_shuffles: 'Distinct deck orderings the player has produced.',
  best_single: 'Biggest single-shuffle payout.',
  best_combo: 'Longest manual-shuffle chain.',
  speed_to_million: 'Time to reach $1M from a fresh run (lower is better).',
};

export function LeaderboardPanel({ state }: Deps): HTMLElement {
  let active: LeaderboardKind = 'lifetime';

  const picker = segmented<LeaderboardKind>('Board',
    BOARD_ORDER.map((k) => ({ id: k, label: BOARD_LABELS[k].toUpperCase() })),
    (k) => { active = k; view.refresh(true); });

  const front = PaneFront({
    theme: 'fame',
    title: 'HALL OF FAME',
    sub: 'Local leaderboards. Share your save string (Stats tab) to carry your rank between devices.',
    purses: [
      { label: 'YOUR RANK', icon: '#', tone: 'red' },
      { label: 'YOUR BEST', icon: '★', tone: 'gold' },
      { label: 'ON THE BOARD', icon: '♟', tone: 'silver' },
    ],
    tools: [picker.el],
  });
  const host = h('div', { class: 'fx-pane__host' });
  const root = h('div', { class: 'view fx-pane leaderboard-view' }, front.el, host);

  const view = liveRender({
    state, root, host,
    key: () => JSON.stringify([active, loadStore()[active].slice(0, 50).map((e) => [e.clientId, e.displayName, e.value])]),
    render: () => {
      const list = loadStore()[active];
      const myId = state.profile.clientId;
      const podium = list.slice(0, 3);
      const rest = list.slice(3, 50);
      const body: Node[] = [];
      if (!list.length) {
        body.push(h('div', { class: 'fx-shop__empty' },
          h('b', {}, 'NO ENTRIES YET'),
          h('span', {}, 'Play a few shuffles to put your name on the board.')));
      } else {
        body.push(h('div', { class: 'fx-podium' },
          ...podium.map((e, i) => h('div', {
            class: `fx-podium__step fx-podium__step--${i + 1}${e.clientId === myId ? ' is-me' : ''}`,
          },
            h('span', { class: 'fx-podium__medal', aria: { hidden: 'true' } }, ['♛', '★', '✦'][i]),
            h('b', { class: 'fx-podium__name' }, e.displayName + (e.clientId === myId ? ' (YOU)' : '')),
            h('span', { class: 'fx-podium__value' }, formatValue(active, e.value)),
            h('span', { class: 'fx-podium__block' }, `#${i + 1}`),
          ))));
        if (rest.length) {
          body.push(h('ol', { class: 'fx-ranks', start: 4 },
            ...rest.map((e, i) => h('li', { class: 'fx-ranks__row' + (e.clientId === myId ? ' is-me' : '') },
              h('span', { class: 'fx-ranks__pos' }, `#${i + 4}`),
              h('span', { class: 'fx-ranks__name' }, e.displayName + (e.clientId === myId ? ' (you)' : '')),
              h('span', { class: 'fx-ranks__val' }, formatValue(active, e.value)),
            ))));
        }
      }
      return [shelf({ slug: 'fame', title: BOARD_LABELS[active], blurb: BOARD_DESC[active], body, layout: 'free' })];
    },
    live: () => {
      const list = loadStore()[active];
      const myId = state.profile.clientId;
      const i = list.findIndex((e) => e.clientId === myId);
      front.setPurse(0, i >= 0 ? `#${i + 1}` : '—');
      front.setPurse(1, i >= 0 ? formatValue(active, list[i]!.value) : '—');
      front.setPurse(2, String(list.length));
      picker.sync(active);
    },
  });

  (root as { __cleanup?: () => void }).__cleanup = () => view.off();
  return root;
}

function formatValue(kind: LeaderboardKind, v: number): string {
  if (kind === 'speed_to_million') {
    if (!isFinite(v) || v <= 0) return '—';
    const s = Math.round(v / 1000);
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins}m ${secs}s`;
  }
  if (kind === 'best_combo') {
    return `${v.toLocaleString()} in a row`;
  }
  if (kind === 'unique_shuffles') {
    return formatShort(v);
  }
  return formatMoney(v);
}
