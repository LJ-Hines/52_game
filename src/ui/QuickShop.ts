/**
 * QuickShop — the small shop window on the left of the game stage, so the
 * player can see (and buy) the next key upgrades without leaving the floor.
 *
 * - Shows the cheapest few upgrades that are unlocked and not yet owned
 *   (decks, tables, Auto-Shuffle, payout upgrades, and the cheapest Rush
 *   Hour upgrade), from the same item list as the Shop tab (shopItems.ts).
 * - Rows you can't afford yet are greyed out with a savings bar; the moment
 *   one becomes affordable it lights up, pulses, and counts in "N READY".
 * - Clicking a lit row buys it. Consumables stay in the Shop tab.
 */
import type { GameState } from '../game/state';
import type { Purchases } from '../game/purchase';
import { h } from '../utils/dom';
import { formatMoney } from '../utils/format';
import { liveRender } from './paneKit';
import { cashShelves, type Item } from './shopItems';

interface Deps {
  state: GameState;
  purchases: Purchases;
  onOpenShop: () => void;
}

/** Shelves the quick shop lists in full (plus one Rush Hour upgrade). */
const CORE = new Set(['tables', 'speed', 'payouts']);
const LIMIT = 5;
/** How long a row glows after it becomes affordable. */
const PULSE_MS = 2400;

export function QuickShop({ state, purchases, onOpenShop }: Deps): HTMLElement {
  const actions = new Map<string, () => void>();
  let items: Item[] = [];

  const count = h('span', { class: 'fx-qs__count' }, '');
  const list = h('div', { class: 'fx-qs__list' });
  const root = h('aside', { class: 'fx-item fx-win fx-qs', aria: { label: 'Quick shop' } },
    h('div', { class: 'fx-win__bar' }, h('h3', {}, 'QUICK SHOP'), count),
    h('div', { class: 'fx-win__body' },
      list,
      h('button', { class: 'fx-qs__more', type: 'button', onClick: onOpenShop }, 'ALL UPGRADES IN THE SHOP ›'),
    ),
  );

  /** When each item last turned affordable (for the pulse). */
  const readySince = new Map<string, number>();
  const wasReady = new Set<string>();
  let first = true;
  let flashId: string | null = null;

  function collect(): void {
    // A capped New Deck stays listed (with why) so it doesn't vanish
    // right after the first purchase; other locked items stay hidden.
    const open = (i: Item): boolean => i.state === 'buy' || i.state === 'poor' || (i.state === 'locked' && i.id === 'line');
    const byPrice = (a: Item, b: Item): number => a.price - b.price;
    const shelves = cashShelves(state, purchases, actions);
    const core = shelves.filter((s) => CORE.has(s.slug)).flatMap((s) => s.items).filter(open);
    // Rush Hour gets one row at most (its cheapest), so it doesn't crowd
    // out decks, Multi-Hand and Auto-Shuffle.
    const rush = (shelves.find((s) => s.slug === 'rush')?.items ?? []).filter(open).sort(byPrice).slice(0, 1);
    items = [...core, ...rush].sort(byPrice).slice(0, LIMIT);
    const now = Date.now();
    const ready = new Set(items.filter((i) => i.state === 'buy').map((i) => i.id));
    for (const id of ready) if (!wasReady.has(id) && !first) readySince.set(id, now);
    wasReady.clear();
    for (const id of ready) wasReady.add(id);
    for (const [id, t] of readySince) if (!ready.has(id) || now - t > PULSE_MS) readySince.delete(id);
    first = false;
  }

  function row(it: Item): HTMLElement {
    const buy = it.state === 'buy';
    const pulse = readySince.has(it.id);
    return h('button', {
      class: `fx-qs__item is-${it.state}${pulse ? ' is-new' : ''}${flashId === it.id ? ' is-bought' : ''}`,
      type: 'button',
      disabled: !buy,
      dataset: { buy: it.id },
      title: `${it.title}: ${it.effect ?? it.desc}`,
      aria: { label: `${it.title}, ${it.state === 'locked' ? it.lockReason ?? 'locked' : `${formatMoney(it.price)}${buy ? ', buy' : ', not enough cash yet'}`}` },
    },
      h('span', { class: 'fx-qs__icon', aria: { hidden: 'true' } }, it.icon),
      h('span', { class: 'fx-qs__text' },
        h('b', { class: 'fx-qs__name' }, it.title),
        it.effect ? h('span', { class: 'fx-qs__eff' }, it.effect) : null,
      ),
      it.state === 'locked'
        ? h('span', { class: 'fx-qs__lock' }, `🔒 ${it.lockReason ?? 'Locked'}`)
        : h('span', { class: 'fx-qs__price' }, buy ? h('small', {}, 'BUY') : null, formatMoney(it.price)),
      it.state === 'poor' ? h('span', { class: 'fx-qs__bar', aria: { hidden: 'true' } }, h('span', {})) : null,
    );
  }

  function render(): Node[] {
    if (!items.length) {
      return [h('div', { class: 'fx-qs__empty' },
        h('b', {}, 'ALL CAUGHT UP'),
        h('span', {}, 'Nothing new to buy here. Check the Shop tab for consumables.'))];
    }
    return items.map(row);
  }

  /** Savings bars and the READY count: cheap in-place updates. */
  function live(): void {
    const n = items.filter((i) => i.state === 'buy').length;
    const txt = n ? `${n} READY` : '';
    if (count.textContent !== txt) count.textContent = txt;
    root.classList.toggle('has-ready', n > 0);
    for (const it of items) {
      if (it.state !== 'poor') continue;
      const fill = list.querySelector<HTMLElement>(`[data-buy="${it.id}"] .fx-qs__bar > span`);
      if (fill) fill.style.width = `${Math.floor(Math.max(0, Math.min(1, state.cash / Math.max(1, it.price))) * 100)}%`;
    }
  }

  const lr = liveRender({
    state,
    root,
    host: list,
    key: () => {
      collect();
      return JSON.stringify([flashId, [...readySince.keys()], items.map((i) => [i.id, i.state, i.price, i.title, i.effect, i.lockReason])]);
    },
    render,
    live,
  });

  // Drop the pulse class once it has played.
  const pulseTimer = window.setInterval(() => { if (readySince.size) lr.refresh(); }, 600);

  list.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-buy]');
    if (!b || b.disabled) return;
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
    window.clearInterval(pulseTimer);
  };
  return root;
}
