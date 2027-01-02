import { ViewId } from '../game/state';
import { h } from '../utils/dom';

export interface TabDef {
  id: ViewId;
  label: string;
  icon: string;
}

export const TABS: readonly TabDef[] = [
  { id: 'game',         label: 'Game',         icon: '♠' },
  { id: 'shop',         label: 'Shop',         icon: '◆' },
  { id: 'daily',        label: 'Daily',        icon: '☾' },
  { id: 'achievements', label: 'Achievements', icon: '★' },
  { id: 'hands',        label: 'Hands',        icon: '♣' },
  { id: 'challenges',   label: 'Challenges',   icon: '♛' },
  { id: 'bonus',        label: 'Bonus Runs',   icon: '♜' },
  { id: 'upgrades',     label: 'Upgrades',     icon: '⚡' },
  { id: 'automation',   label: 'Control Room', icon: '⟳' },
  { id: 'manage',       label: 'Manage',       icon: '⚙' },
  { id: 'leaderboard',  label: 'Leaderboard',  icon: '◈' },
  { id: 'archive',      label: 'Archive',      icon: '✦' },
  { id: 'stats',        label: 'Stats',        icon: '▤' },
];

export function Tabs(
  active: ViewId,
  onSelect: (id: ViewId) => void,
): HTMLElement {
  return h('nav', { class: 'tabs', aria: { label: 'Main sections' } },
    ...TABS.map((t) =>
      h('button', {
        class: 'tab' + (t.id === active ? ' is-active' : ''),
        onClick: () => onSelect(t.id),
        aria: { current: t.id === active ? 'page' : 'false' },
        // data-tab lets the tutorial spotlight individual tabs by selector
        dataset: { tab: t.id },
      },
        h('span', { class: 'tab__icon' }, t.icon),
        h('span', {}, t.label),
      ),
    ),
  );
}
