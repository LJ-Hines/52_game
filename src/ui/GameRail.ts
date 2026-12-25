/**
 * GameRail — the panel beside the stage in the Game tab.
 *
 *   Missions           Daily Hands + Weekly Missions — open once the first
 *                      Floor Manager is hired; collapses itself while you
 *                      sit at a table
 *   Recent Rare Hands  Four of a Kind and up — from every table on the floor,
 *                      or only from the table you're sitting at
 *   Shop note          at a table only: where the other upgrades live
 *
 * Phones show only the missions, in the dock (GamePanel moves `missions` there).
 *
 * Purchases live elsewhere: Multi-Hand / decks / table upgrades in the
 * table header, Auto-Shuffle beside SHUFFLE, everything else in the Shop tab.
 */
import { FEATURES } from '../game/features';
import type { GameState } from '../game/state';
import type { Purchases } from '../game/purchase';
import { h } from '../utils/dom';
import { MissionsCard, type MissionsDeps } from './MissionsCard';
import { RareHandsList } from './RareHandsList';

interface Deps {
  state: GameState;
  purchases: Purchases;
  onOpenShop: () => void;
  onMissions?: MissionsDeps['onCount'];
}

export function GameRail({ state, onOpenShop, onMissions }: Deps): { el: HTMLElement; missions: HTMLElement } {
  const dailyHost = h('div', { class: 'fx-rail__daily' });
  const recentTitle = h('h3', {}, 'RECENT RARE HANDS');
  const recentSub = h('span', { class: 'fx-rare__sub' }, '4 OF A KIND & UP');
  const recentBody = h('div', { class: 'fx-win__body' });
  const recentHost = h('div', { class: 'fx-item fx-win fx-rail__recent' },
    h('div', { class: 'fx-win__bar' }, recentTitle, recentSub),
    recentBody,
  );
  const manageNote = h('span', {}, '');
  const note = h('div', { class: 'fx-item fx-item--note' },
    h('p', {}, `Auto-Shuffle${FEATURES.consumables ? ', consumables' : ''} and more are in the `,
      h('button', { class: 'fx-link', type: 'button', onClick: onOpenShop }, 'Shop tab'),
      '.', manageNote),
  );
  const root = h('aside', { class: 'fx-rail', aria: { label: 'Missions and rare hands' } },
    dailyHost,
    recentHost,
    note,
  );

  const sitting = (): number | null => (state.floorMode ? state.floorOpenTableId : state.activeTableId);

  function sync(): void {
    const tableId = sitting();
    note.hidden = tableId === null;
    const mt = state.platinumUnlocked ? ' Cash out for platinum in Manage.' : state.manageUnlocked ? ' Lucky Charms are in Manage.' : '';
    if (manageNote.textContent !== mt) manageNote.textContent = mt;
    const title = tableId === null ? 'RECENT RARE HANDS' : `RARE HANDS · TABLE ${tableId}`;
    if (recentTitle.textContent !== title) recentTitle.textContent = title;
  }

  // Missions (Daily Hands + Weekly Missions) — hidden until the Floor Manager.
  const daily: HTMLElement = MissionsCard({ state, onCount: onMissions });
  dailyHost.appendChild(daily);

  // Recent rare hands — refreshed at most once a second, or at once when
  // you sit down / stand up.
  let recentAt = 0;
  let lastTable: number | null | undefined;
  let recentHtml = '';
  function syncRecent(): void {
    const now = Date.now();
    const tableId = sitting();
    if (tableId === lastTable && now - recentAt < 1000) return;
    recentAt = now;
    lastTable = tableId;
    const list = RareHandsList({ state, limit: 6, tableId });
    if (list.outerHTML === recentHtml) return;
    recentHtml = list.outerHTML;
    recentBody.replaceChildren(list);
  }

  sync();
  syncRecent();
  const off = state.events.on('change', () => { sync(); syncRecent(); });

  (root as { __cleanup?: () => void }).__cleanup = () => {
    off();
    (daily as { __cleanup?: () => void }).__cleanup?.();
  };
  return { el: root, missions: dailyHost };
}
