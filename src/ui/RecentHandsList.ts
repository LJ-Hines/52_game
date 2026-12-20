/** RecentHandsList — reusable list of the last N scored hands (newest first). */
import { GameState } from '../game/state';
import { h } from '../utils/dom';
import { formatMoney } from '../utils/format';

export interface RecentHandsListProps {
  state: GameState;
  /** Max entries to show. Defaults to 25. */
  limit?: number;
  /** If true, renders the compact rail variant. */
  compact?: boolean;
}

export function RecentHandsList({
  state,
  limit = 25,
  compact = false,
}: RecentHandsListProps): HTMLElement {
  if (state.history.length === 0) {
    return h('div', { class: 'empty-state' }, 'Shuffle to start collecting hands.');
  }
  return h('ul', { class: 'history-list' + (compact ? ' history-list--compact' : '') },
    ...state.history.slice(0, limit).map((e) =>
      h('li', {},
        h('span', { class: 'hand' }, e.handType),
        h('span', { class: 'gain' }, `+${formatMoney(e.gain)}`),
        h('span', { class: 'time' },
          `Line ${e.lineId + 1} · ${timeAgo(Date.now() - e.timestamp)}`),
      ),
    ),
  );
}

export function timeAgo(ms: number): string {
  if (ms < 1000) return 'now';
  if (ms < 60_000) return `${Math.floor(ms / 1000)}s ago`;
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m ago`;
  return `${Math.floor(ms / 3_600_000)}h ago`;
}
