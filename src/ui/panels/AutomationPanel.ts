/**
 * AutomationPanel — "The Control Room": everything that runs by itself, and
 * its switches.
 *
 *   Auto-Shuffle  on / off, and what makes it better (Auto Speed, the Night
 *                 Safe: the same cards as in the Shop)
 *   Your Staff    a switch per automation talent the player has learned, or a
 *                 "???" that says how to get the first one
 *   Auto-Buy      which tables the staff may spend cash on
 *
 * The tab (`automation` in code and saves) opens with Auto-Shuffle and stays
 * (state.automationUnlocked). The switches where you play are still there: AUTO beside SHUFFLE, and AUTO-BUY
 * in the Quick Shop and on the table.
 */
import { MYSTERY_ICON, MYSTERY_NAME, cashOutHint } from '../../game/mysteries';
import {
  AUTO_KINDS, autoBuyText, autoBuys, autoOn, autoOnAway, autoOwned, setAutoBuy, type AutoKind,
} from '../../game/prestigePerks';
import type { Purchases } from '../../game/purchase';
import type { GameState } from '../../game/state';
import { autoIntervalMs } from '../../game/trials';
import { h } from '../../utils/dom';
import { boxTag } from '../tagBox';
import { PaneFront, compactCards, liveRender, shelf } from '../paneKit';
import { phonePager } from '../phonePager';
import { productCard, syncSaving } from '../productCard';
import { cashShelves, type Item } from '../shopItems';

const STAFF: Record<AutoKind, [string, string]> = {
  tips: ['TIP RUNS', 'Floor Manager empties full tip jars'],
  decks: ['DECK BUYER', 'Floor Manager buys decks costing up to 25% of your cash'],
  pit: ['PIT BOSS RUNS', 'Starts his jobs, opens boxes, places charms'],
  tables: ['FLOOR EXPANSION', 'Casino Manager buys the next table you can afford'],
  shop: ['SHOP STEWARD', 'Buys upgrades costing up to 50% of your cash'],
  upgrades: ['RENOVATIONS', 'Upgrades full tables to the same type, for up to 50% of your cash'],
};
/** The Shop's cards that belong to Auto-Shuffle: it, or what improves it. */
const CARDS = { locked: ['auto'], open: ['speed', 'night_safe'] };

interface Deps { state: GameState; purchases: Purchases }

export function AutomationPanel({ state, purchases }: Deps): HTMLElement {
  const front = PaneFront({
    theme: 'control',
    title: 'THE CONTROL ROOM',
    sub: 'Everything in your casino that runs by itself. Switch any of it on or off whenever you like.',
    purses: [
      { label: 'AUTO-SHUFFLE', icon: '⟳', tone: 'mint' },
      { label: 'SWITCHED ON', icon: '✓', tone: 'gold' },
    ],
  });
  const host = h('div', { class: 'fx-pane__host' });
  const root = h('div', { class: 'view fx-pane view--automation' }, front.el, host);

  const actions = new Map<string, () => void>();
  const items = (): Item[] => {
    const want = state.shop.autoShuffleUnlocked ? CARDS.open : CARDS.locked;
    return cashShelves(state, purchases, actions).flatMap((s) => s.items).filter((i) => want.includes(i.id));
  };
  const owned = (): AutoKind[] => AUTO_KINDS.filter((k) => autoOwned(state, k));
  const shuffling = (): boolean => state.shop.autoShuffleUnlocked && state.shop.autoShuffleEnabled;
  const pace = (): string => `${(autoIntervalMs(state) / 1000).toFixed(2)}s`;

  /** A switch: its name on the tag, the switch, ON / OFF, and what it does. */
  const toggle = (id: string, name: string, what: string, on: boolean | 'some', word = on ? 'ON' : 'OFF'): HTMLElement => h('button', {
    class: `fx-tagbox fx-auto-desk__btn${on === 'some' ? ' is-some' : on ? ' is-on' : ''}`, type: 'button', dataset: { toggle: id },
    aria: { pressed: on === 'some' ? 'mixed' : String(on) },
  },
    boxTag(name),
    h('i', { aria: { hidden: 'true' } }),
    h('em', {}, word),
    what ? h('small', {}, what) : null);

  function shuffleShelf(): HTMLElement {
    const has = state.shop.autoShuffleUnlocked;
    return shelf({
      slug: 'auto-shuffle', page: 'shuffle', title: 'Auto-Shuffle', layout: 'free',
      blurb: has ? 'Every table shuffles by itself, here and while you\'re away.' : 'Each run starts by hand. Buy Auto-Shuffle again and every table shuffles by itself.',
      body: [
        ...(has ? [h('div', { class: 'fx-auto-desk fx-auto-desk--shuffle' },
          toggle('shuffle', 'AUTO-SHUFFLE', `Every table, every ${pace()}`, state.shop.autoShuffleEnabled))] : []),
        h('div', { class: 'fx-shelf__items' }, ...items().map((i) => productCard(i))),
      ],
    });
  }

  function staffShelf(): HTMLElement {
    const mine = owned();
    return shelf({
      slug: 'auto-staff', page: mine.length ? 'staff' : 'shuffle', title: mine.length ? 'Your Staff' : MYSTERY_NAME, layout: 'free',
      ...(mine.length ? {
        blurb: 'Jobs your managers do for you, from the Talent Ledger.',
        badge: `${mine.filter((k) => autoOn(state, k)).length}/${mine.length} ON`,
      } : {}),
      body: mine.length
        ? h('div', { class: 'fx-auto-desk fx-auto-desk--staff' }, ...mine.map((k) =>
          toggle(k, STAFF[k][0], STAFF[k][1] + (autoOnAway(state, k) ? '. Works while away' : ''), state.autoDesk[k])))
        : h('div', { class: 'fx-lucky__locked' },
          h('span', { class: 'fx-lucky__what', aria: { hidden: 'true' } }, MYSTERY_ICON),
          h('div', {}, h('b', {}, MYSTERY_NAME),
            h('span', {}, `🔒 ${state.platinumUnlocked ? 'Learn an Automation talent in the Talent Ledger' : cashOutHint()}`))),
    });
  }

  function tablesShelf(): HTMLElement {
    const on = state.tables.filter((t) => !t.autoOff).length;
    const size = state.tables.length;
    return shelf({
      slug: 'auto-tables', page: 'tables', title: 'Auto-Buy by Table', layout: 'free',
      blurb: `Where your staff may spend cash on ${autoBuyText(state)}. Saving up? Switch a table off, or all of them.`,
      badge: `${on}/${size} ON`,
      body: h('div', { class: 'fx-auto-tables' },
        ...(size > 1 ? [toggle('tables-all', 'ALL TABLES', '', on === size ? true : on > 0 ? 'some' : false, on === size ? 'ON' : on ? `${on}/${size}` : 'OFF')] : []),
        ...state.tables.map((t) => toggle(`table-${t.id}`, `TABLE ${t.id}`, '', !t.autoOff))),
    });
  }

  const view = liveRender({
    state, root, host,
    key: () => JSON.stringify([
      state.shop.autoShuffleUnlocked, state.shop.autoShuffleEnabled, pace(), items(),
      owned().map((k) => [k, state.autoDesk[k], autoOnAway(state, k)]), state.platinumUnlocked,
      autoBuys(state) && [autoBuyText(state), state.tables.map((t) => [t.id, !t.autoOff])],
    ]),
    render: () => [shuffleShelf(), staffShelf(), ...(autoBuys(state) ? [tablesShelf()] : [])],
    live: () => {
      const has = state.shop.autoShuffleUnlocked;
      front.setPurse(0, !has ? 'NOT YET' : shuffling() ? pace() : 'OFF', shuffling() ? 'Time between shuffles' : '');
      const mine = owned();
      const on = mine.filter((k) => autoOn(state, k)).length + (shuffling() ? 1 : 0);
      front.setPurse(1, `${on}/${mine.length + (has ? 1 : 0)}`, 'Auto-Shuffle and your staff');
      for (const it of items()) {
        const el = it.state === 'poor' ? host.querySelector<HTMLElement>(`[data-save="${it.id}"]`) : null;
        if (el) syncSaving(el, it, state.cash);
      }
    },
  });

  host.addEventListener('click', (e) => {
    const at = e.target as HTMLElement;
    const buy = at.closest<HTMLButtonElement>('[data-buy]');
    if (buy) { if (!buy.disabled) actions.get(buy.dataset.buy!)?.(); return; }
    const id = at.closest<HTMLElement>('[data-toggle]')?.dataset.toggle;
    if (!id) return;
    if (id === 'shuffle') purchases.toggleAutoShuffle();
    // Any table on: all off. All off: all on. (As in the Quick Shop.)
    else if (id === 'tables-all') setAutoBuy(state, state.tables, state.tables.every((t) => t.autoOff));
    else if (id.startsWith('table-')) {
      const t = state.tableById(Number(id.slice(6)));
      if (t) setAutoBuy(state, [t], !!t.autoOff);
    } else {
      const k = id as AutoKind;
      state.autoDesk[k] = !state.autoDesk[k];
      state.markChanged();
    }
    // The page was redrawn: keep keyboard focus on the same switch.
    host.querySelector<HTMLElement>(`[data-toggle="${id}"]`)?.focus({ preventScroll: true });
  });

  const offCompact = compactCards(root);
  const pager = phonePager(root, { id: 'automation', shelves: { shuffle: ['⟳', 'SHUFFLE'], staff: ['✓', 'STAFF'], tables: ['▣', 'AUTO-BUY'] } });
  (root as { __cleanup?: () => void }).__cleanup = () => { view.off(); offCompact(); pager.off(); };
  return root;
}
