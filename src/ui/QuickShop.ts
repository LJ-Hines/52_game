/**
 * QuickShop — the small shop window on the left of the game stage, so the
 * player can see (and buy) the next key upgrades without leaving the floor.
 *
 *   QUICK SHOP            2 READY
 *   ◀  TABLE 2 · LV1 · 9/52  ▶     pick the table you're buying for
 *   BUY ALL                        its decks and Multi-Hand, as cash allows
 *   AUTO-BUY  TABLE 2 ON · ALL TABLES ON  switches, once automation is learned
 *   New Deck · Multi-Hand · payouts… that table's upgrades
 *   ── ALL TABLES ──
 *   Auto-Shuffle · Auto Speed · Night Safe · New Table
 *
 * Nothing else goes in here, by request, to keep it short: Rush Hour, Valet
 * Parking and the Shuffle Chain are in the Shop tab.
 *
 * - Lists the table's cheapest few upgrades that are unlocked and not yet owned,
 *   from the same item list as the Shop tab (shopItems.ts).
 * - Rows you can't afford yet are greyed out with a savings bar; the moment
 *   one becomes affordable it lights up, pulses, and counts in "N READY".
 * - Clicking a lit row buys it.
 * - Pointing at any row, or holding a finger on it, shows its card from the
 *   Shop tab (ItemTip.ts). Letting go after a hold never buys.
 * - Phones (PhoneDock.ts): two rows of four small tiles, no title bar.
 */
import { FEATURES } from '../game/features';
import { tableCapNeeds } from '../game/mysteries';
import type { GameState } from '../game/state';
import type { Purchases } from '../game/purchase';
import { h } from '../utils/dom';
import { formatMoney } from '../utils/format';
import { liveRender } from './paneKit';
import { cashShelves, type Item } from './shopItems';
import { ItemTip } from './ItemTip';
import { TablePicker } from './TablePicker';
import { BuyAllButton } from './BuyAllButton';
import { AutoBuyRow } from './AutoBuySwitch';

interface Deps {
  state: GameState;
  purchases: Purchases;
  onOpenShop: () => void;
  /** How many can be bought now, and whether the AUTO-BUY row shows. */
  onReady?: (n: number, auto: boolean) => void;
}

/** The next table, when the floor is full: what makes room, in a few words
 *  (and fewer, for a phone's tile). */
const ROOM_FOR: Record<ReturnType<typeof tableCapNeeds>, [wide: string, tile: string]> = {
  cashout: ['After you cash out', 'Cash out first'],
  talent: ['Learn More Tables', 'Learn a talent'],
  run: ['Not in this run', 'Not this run'],
};
/** The only upgrades for the whole casino in here. */
const GLOBALS = new Set(['auto', 'speed', 'night_safe', 'table']);
const TABLE_LIMIT = 4;
/** Phones show small tiles, three to a row, so two full rows fit. */
const TILE_LIMIT = 6;
const TILE_MQ = '(max-width: 860px)';
/** The phone dock has room for one row. */
const DOCK_LIMIT = 4;
const ALWAYS = new Set(['line', 'multi', 'table_upgrade']);
const DOCK_MQ = '(max-width: 600px)';
/** How long a row glows after it becomes affordable. */
const PULSE_MS = 2400;

export function QuickShop({ state, purchases, onOpenShop, onReady }: Deps): HTMLElement {
  const actions = new Map<string, () => void>();
  let tableItems: Item[] = [];
  let globalItems: Item[] = [];

  const tiles = window.matchMedia(TILE_MQ);
  const dock = window.matchMedia(DOCK_MQ);
  const room = (wide: number): number => (dock.matches ? DOCK_LIMIT : tiles.matches ? TILE_LIMIT : wide);
  const picker = TablePicker(state, purchases);
  const buyAll = BuyAllButton(state, purchases);
  const auto = AutoBuyRow(state);
  const count = h('span', { class: 'fx-qs__count' }, '');
  const list = h('div', { class: 'fx-qs__list' });
  const root = h('aside', { class: 'fx-item fx-win fx-qs', aria: { label: 'Quick shop' } },
    h('div', { class: 'fx-win__bar' }, h('h3', {}, 'QUICK SHOP'), count),
    h('div', { class: 'fx-win__body' },
      picker.el,
      buyAll.el,
      auto.el,
      list,
      h('button', { class: 'fx-qs__more', type: 'button', onClick: onOpenShop }, 'ALL UPGRADES IN THE SHOP ›'),
    ),
  );

  /** When each row last turned affordable (for the pulse). Table rows are
   *  keyed by table, so flicking tables doesn't flash everything. */
  const readySince = new Map<string, number>();
  const wasReady = new Set<string>();
  let lastTable: number | null = null;
  let flashId: string | null = null;

  /** Which shelf each item came from, for its colour. */
  const shelfOf = new Map<string, string>();

  const all = (): Item[] => [...tableItems, ...globalItems];
  const rowKey = (it: Item, table: boolean): string => (table ? `${state.activeTableId}:${it.id}` : it.id);

  function collect(): void {
    // A capped New Deck stays listed (with why) so it doesn't vanish right
    // after the first purchase, and so does the next table on a full floor;
    // other locked items stay hidden.
    const floorFull = !state.bonusRun && state.tables.length >= state.tableCap;
    const open = (i: Item): boolean => i.state === 'buy' || i.state === 'poor'
      || (i.state === 'locked' && !i.mystery && (i.id === 'line' || (i.id === 'table' && floorFull)));
    const byPrice = (a: Item, b: Item): number => a.price - b.price;
    const shelves = cashShelves(state, purchases, actions);
    for (const s of shelves) for (const i of s.items) shelfOf.set(i.id, s.slug);
    const shelf = (slug: string): Item[] => (shelves.find((s) => s.slug === slug)?.items ?? []).filter(open);
    tableItems = shelf('tables').sort(byPrice);
    // Decks, Multi-Hand and table upgrades are bought here only (the table has
    // no buttons for them), so those always get a spot, however cheap the
    // others are.
    tableItems.sort((a, b) => Number(ALWAYS.has(b.id)) - Number(ALWAYS.has(a.id)));
    tableItems = tableItems.slice(0, room(TABLE_LIMIT)).sort(byPrice);
    globalItems = shelf('speed').filter((i) => GLOBALS.has(i.id))
      .sort((a, b) => Number(a.state === 'locked') - Number(b.state === 'locked') || byPrice(a, b));

    const now = Date.now();
    const first = lastTable === null;
    const switched = !first && lastTable !== state.activeTableId;
    lastTable = state.activeTableId;
    const ready: [string, boolean][] = [
      ...tableItems.filter((i) => i.state === 'buy').map((i) => [rowKey(i, true), true] as [string, boolean]),
      ...globalItems.filter((i) => i.state === 'buy').map((i) => [rowKey(i, false), false] as [string, boolean]),
    ];
    // Pulse only what newly became affordable, not what a table flick shows.
    for (const [k, table] of ready) {
      if (!first && !wasReady.has(k) && !(switched && table)) readySince.set(k, now);
    }
    wasReady.clear();
    for (const [k] of ready) wasReady.add(k);
    for (const [k, t] of readySince) if (!wasReady.has(k) || now - t > PULSE_MS) readySince.delete(k);
  }

  function row(it: Item, table: boolean): HTMLElement {
    const buy = it.state === 'buy';
    const locked = it.state === 'locked';
    const next = locked && it.id === 'table' ? ROOM_FOR[tableCapNeeds(state)][dock.matches ? 1 : 0] : null;
    const pulse = readySince.has(rowKey(it, table));
    return h('button', {
      class: `fx-qs__item is-${it.state}${pulse ? ' is-new' : ''}${flashId === it.id ? ' is-bought' : ''}`,
      type: 'button',
      dataset: { buy: it.id },
      // Not `disabled`: a greyed row can still be pointed at to read about it.
      aria: { ...(buy ? {} : { disabled: 'true' }), description: `${it.effect ? `${it.effect}. ` : ''}${it.desc}`, label: `${it.title}, ${locked ? it.lockReason ?? 'locked' : `${formatMoney(it.price)}${buy ? ', buy' : ', not enough cash yet'}`}` },
    },
      h('span', { class: 'fx-qs__icon', aria: { hidden: 'true' } }, next ? '?' : it.icon),
      // ("Full House Payout" is too long for a phone's tile.)
      h('b', { class: 'fx-qs__name' }, next ? `Table ${state.tables.length + 1}` : dock.matches ? it.title.replace(/ Payout$/, ' Pay') : it.title),
      locked ? null : h('span', { class: 'fx-qs__price' }, formatMoney(it.price)),
      h('span', { class: 'fx-qs__eff' }, next ?? (locked ? `🔒 ${it.lockReason ?? 'Locked'}` : it.effect ?? '')),
      it.state === 'poor' ? h('span', { class: 'fx-qs__bar', aria: { hidden: 'true' } }, h('span', {})) : null,
    );
  }

  function render(): Node[] {
    return [
      tableItems.length
        ? h('div', { class: 'fx-qs__rows' }, ...tableItems.map((it) => row(it, true)))
        : h('div', { class: 'fx-qs__empty' }, `Nothing more to buy for Table ${state.activeTableId} yet.`),
      h('div', { class: 'fx-qs__sect' }, h('span', {}, 'ALL TABLES')),
      globalItems.length
        ? h('div', { class: 'fx-qs__rows' }, ...globalItems.map((it) => row(it, false)))
        : h('div', { class: 'fx-qs__empty' }, FEATURES.consumables ? 'All caught up. Consumables are in the Shop tab.' : 'All caught up. The Shop tab has the rest.'),
    ];
  }

  /** Picker, savings bars and the READY count: cheap in-place updates. */
  function live(): void {
    picker.sync();
    buyAll.sync();
    auto.sync();
    const n = all().filter((i) => i.state === 'buy').length;
    const txt = n ? `${n} READY` : '';
    if (count.textContent !== txt) count.textContent = txt;
    root.classList.toggle('has-ready', n > 0);
    onReady?.(n, !auto.el.hidden);
    tip.sync();
    for (const it of all()) {
      if (it.state !== 'poor') continue;
      const fill = list.querySelector<HTMLElement>(`[data-buy="${it.id}"] .fx-qs__bar > span`);
      if (fill) fill.style.width = `${Math.floor(Math.max(0, Math.min(1, state.cash / Math.max(1, it.price))) * 100)}%`;
    }
  }

  const tip = ItemTip({
    list,
    panel: root,
    item: (id) => all().find((i) => i.id === id),
    shelf: (id) => shelfOf.get(id) ?? 'tables',
    cash: () => state.cash,
  });

  const lr = liveRender({
    state,
    root,
    host: list,
    key: () => {
      collect();
      const k = (i: Item): unknown[] => [i.id, i.state, i.price, i.title, i.effect, i.lockReason];
      return JSON.stringify([state.activeTableId, flashId, tableCapNeeds(state), [...readySince.keys()], tableItems.map(k), globalItems.map(k)]);
    },
    render,
    live,
  });

  const onTiles = (): void => { lr.refresh(); };
  tiles.addEventListener('change', onTiles);
  dock.addEventListener('change', onTiles);

  // Drop the pulse class once it has played.
  const pulseTimer = window.setInterval(() => { if (readySince.size) lr.refresh(); }, 600);

  list.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-buy]');
    // (Pressed to read it, not to buy it.)
    if (!b || tip.wasHeld() || b.getAttribute('aria-disabled') === 'true') return;
    const id = b.dataset.buy!;
    const act = actions.get(id);
    if (!act) return;
    flashId = id;
    act();
    window.setTimeout(() => { if (flashId === id) { flashId = null; lr.refresh(); } }, 600);
    lr.refresh();
  });

  (root as { __cleanup?: () => void }).__cleanup = () => {
    lr.off();
    tip.off();
    tiles.removeEventListener('change', onTiles);
    dock.removeEventListener('change', onTiles);
    window.clearInterval(pulseTimer);
  };
  return root;
}
