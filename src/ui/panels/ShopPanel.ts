/**
 * ShopPanel — the Shop tab, laid out like a casino pro shop.
 *
 *   ┌ awning ───────────────────────────────────────────┐
 *   │ THE PRO SHOP sign            wallet: $cash · ♟chips│
 *   │ [ SHOP ] [ CHIP SHOP ]        [ALL] [CAN BUY] [HIDE SOLD]
 *   └───────────────────────────────────────────────────┘
 *   shelf: sign + product cards on a wooden plank
 *
 * Each product card: display window (big icon, tier pips, price tag,
 * READY ribbon / SOLD stamp / lock panel), title, "now → next" effect,
 * short description, and a BUY button or a savings bar ("$X more").
 *
 * Cards are rebuilt only when something they show changes (affordability,
 * level, price…). Savings bars and the wallet update in place every tick,
 * so a button is never swapped out between press and release.
 */
import { FEATURES } from '../../game/features';
import { GameState, type ShopSubTab } from '../../game/state';
import { Purchases } from '../../game/purchase';
import { h } from '../../utils/dom';
import { boxTag } from '../tagBox';
import { formatMoney } from '../../utils/format';
import {
  HAND_BOOSTERS,
  HAND_BOOSTER_IDS,
  ROW_REBIRTH_COST,
  COMBO_INSURANCE_COST,
  COMBO_INSURANCE_MAX,
  INSURANCE_SLOWS,
  ARCHIVE_CAP_BONUS_COST,
  ARCHIVE_CAP_BONUS_PER_PURCHASE,
  PREMIUM_THEME_COST,
  type HandBoosterId,
} from '../../game/chipShop';
import { HAND_UPGRADE_ROWS, ensureRow } from '../../game/handUpgrades';
import { shopUnlockState, type ShopUnlockId } from '../../game/shopUnlocks';
import { TablePicker } from '../TablePicker';
import { BuyAllButton } from '../BuyAllButton';
import { cashShelves, stateFrom, type Item, type Shelf } from '../shopItems';
import { MYSTERY_ICON, MYSTERY_NAME, rushKnown } from '../../game/mysteries';
import { compactCards, cardInfo, mysteryCard } from '../paneKit';
import { windowArt } from '../art/cardArt';
import { phonePager } from '../phonePager';

interface Deps {
  state: GameState;
  purchases: Purchases;
}

type Filter = 'all' | 'ready';
const PREF_KEY = '52game.shopFilter';

function loadPrefs(): { filter: Filter; hideSold: boolean } {
  try {
    const raw = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as { filter?: Filter; hideSold?: boolean };
    return { filter: raw.filter === 'ready' ? 'ready' : 'all', hideSold: raw.hideSold === true };
  } catch {
    return { filter: 'all', hideSold: false };
  }
}
function savePrefs(p: { filter: Filter; hideSold: boolean }): void {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* ignore */ }
}

const priceText = (n: number, cur: 'cash' | 'chips'): string =>
  cur === 'chips' ? `♟ ${n.toLocaleString()}` : formatMoney(n);

export function ShopPanel(deps: Deps): HTMLElement {
  const { state, purchases } = deps;
  const prefs = loadPrefs();

  // ── Static frame ────────────────────────────────────────────────────
  const cashEl = h('b', {}, '');
  const chipsEl = h('b', {}, '');
  const signTitle = h('h2', { class: 'fx-shop__sign-title' }, '');
  const signSub = h('p', { class: 'fx-shop__sign-sub' }, '');
  const tabBtns: Record<ShopSubTab, HTMLButtonElement> = {
    cash: h('button', { class: 'fx-shop__tab', type: 'button', onClick: () => setTab('cash') },
      h('span', { aria: { hidden: 'true' } }, '◆'), 'SHOP') as HTMLButtonElement,
    chip: h('button', { class: 'fx-shop__tab fx-shop__tab--chip', type: 'button', onClick: () => setTab('chip') },
      h('span', { aria: { hidden: 'true' } }, '♟'), 'CHIP SHOP') as HTMLButtonElement,
  };
  const fAll = h('button', { class: 'fx-shop__filter', type: 'button', onClick: () => setFilter('all') }, 'ALL') as HTMLButtonElement;
  const fReady = h('button', { class: 'fx-shop__filter', type: 'button', onClick: () => setFilter('ready') }, 'CAN BUY') as HTMLButtonElement;
  const fSold = h('button', { class: 'fx-shop__filter', type: 'button', onClick: () => { prefs.hideSold = !prefs.hideSold; savePrefs(prefs); sync(true); } }, 'HIDE SOLD') as HTMLButtonElement;

  const front = h('header', { class: 'fx-shop__front' },
    h('div', { class: 'fx-shop__awning', aria: { hidden: 'true' } }),
    h('div', { class: 'fx-shop__frontrow' },
      h('div', { class: 'fx-shop__sign' }, signTitle, signSub),
      h('div', { class: 'fx-shop__wallet', aria: { label: 'Your wallet' } },
        h('div', { class: 'fx-shop__purse fx-tagbox' },
          h('span', { class: 'fx-shop__coin', aria: { hidden: 'true' } }, '$'),
          boxTag('CASH', 'small'),
          h('span', {}, cashEl)),
        h('div', { class: 'fx-shop__purse fx-shop__purse--chips fx-tagbox fx-tagbox--plum', hidden: !FEATURES.chips },
          h('span', { class: 'fx-shop__coin fx-shop__coin--chip', aria: { hidden: 'true' } }, '♟'),
          boxTag('CHIPS', 'small'),
          h('span', {}, chipsEl)),
      ),
    ),
    h('div', { class: 'fx-shop__bar' },
      // Chip shop parked for now (FEATURES.chips): no tab strip with one tab.
      h('div', { class: 'fx-shop__tabs', role: 'tablist', hidden: !FEATURES.chips }, tabBtns.cash, tabBtns.chip),
      h('div', { class: 'fx-shop__filters', role: 'group', aria: { label: 'Filter' } }, fAll, fReady, fSold),
    ),
  );
  const shelvesEl = h('div', { class: 'fx-shop__shelves' });
  const root = h('div', { class: 'view fx-shop' }, front, shelvesEl);

  function setTab(id: ShopSubTab): void {
    if (state.shopSubTab === id) return;
    state.shopSubTab = id;
    state.markChanged();
  }
  function setFilter(f: Filter): void {
    prefs.filter = f;
    savePrefs(prefs);
    sync(true);
    pager.reset();
  }

  // ── Model ───────────────────────────────────────────────────────────
  const actions = new Map<string, () => void>();

  function chipShelves(): Shelf[] {
    actions.clear();
    const chips = state.chipShop.chips;

    const boosters: Item[] = HAND_BOOSTER_IDS.map((id) => {
      const def = HAND_BOOSTERS[id];
      const owned = state.chipShop.handBoosters[id] === true;
      const gate = shopUnlockState(state, id as ShopUnlockId);
      actions.set(`b_${id}`, () => { purchases.buyHandBooster(id as HandBoosterId); });
      return {
        id: `b_${id}`, icon: def.icon, title: def.name,
        effect: 'Pays ×1 → ×2',
        desc: def.desc,
        price: def.cost, currency: 'chips' as const,
        state: owned ? 'owned' as const : stateFrom(purchases.canBuyHandBooster(id).ok, gate.ok),
        lockReason: gate.badge || undefined,
      };
    });

    const rebirths: Item[] = HAND_UPGRADE_ROWS.map((def) => {
      const st = ensureRow(state.handUpgrades, def.id);
      const r = st.rebirthCount ?? 0;
      const bonus = Math.round((Math.pow(1.25, r + 1) - 1) * 100);
      actions.set(`r_${def.id}`, () => { purchases.rebirthRow(def.id); });
      return {
        id: `r_${def.id}`, icon: def.emblem, title: `Rebirth · ${def.label}`,
        effect: `Tier ${st.tier ?? 0} → 0 · +${bonus}% forever`,
        desc: `Resets the ${def.label} upgrade row for a permanent +25% (stacks per rebirth).`,
        price: ROW_REBIRTH_COST, currency: 'chips' as const,
        state: stateFrom(chips >= ROW_REBIRTH_COST, true),
        buyLabel: 'REBIRTH',
        ...(r > 0 ? { note: `Reborn ×${r}` } : {}),
      };
    });

    const utility: Item[] = [];
    utility.push({
      id: 'insurance', icon: '🛡', title: 'Combo Insurance',
      effect: `Chain drops ${Math.round(INSURANCE_SLOWS * 100 * Math.min(COMBO_INSURANCE_MAX, state.chipShop.comboInsurance + 1))}% slower`,
      desc: 'When you stop, your shuffle chain slides back down. Each level makes it slide slower. Kept across runs.',
      price: COMBO_INSURANCE_COST, currency: 'chips',
      state: state.chipShop.comboInsurance >= COMBO_INSURANCE_MAX ? 'owned' : stateFrom(purchases.canBuyComboInsurance().ok, true),
      stack: state.chipShop.comboInsurance,
    });
    actions.set('insurance', () => { purchases.buyComboInsurance(); });
    utility.push({
      id: 'archive', icon: '📜', title: 'Archive Expansion',
      effect: `+${state.chipShop.archiveCapBonus} → +${state.chipShop.archiveCapBonus + ARCHIVE_CAP_BONUS_PER_PURCHASE} slots`,
      desc: 'More room in your shuffle archive for the hands worth keeping.',
      price: ARCHIVE_CAP_BONUS_COST, currency: 'chips',
      state: stateFrom(purchases.canBuyArchiveCap().ok, true),
    });
    actions.set('archive', () => { purchases.buyArchiveCap(); });
    utility.push({
      id: 'theme', icon: '✨', title: 'Premium Card Theme',
      desc: 'A richer card-back gloss and gold-tinted felt.',
      price: PREMIUM_THEME_COST, currency: 'chips',
      state: state.chipShop.premiumThemeUnlocked ? 'owned' : stateFrom(purchases.canBuyPremiumTheme().ok, true),
    });
    actions.set('theme', () => { purchases.buyPremiumTheme(); });

    return [
      { slug: 'boosters', title: 'Hand Boosters', blurb: 'Permanent ×2 for one hand type. Stacks with the cash ×2 upgrades.', items: boosters },
      { slug: 'rebirth', title: 'Row Rebirth', blurb: 'Trade a Hand Upgrade row\'s tiers for a permanent bonus.', items: rebirths },
      { slug: 'utility', title: 'Utility', blurb: 'Insurance, archive space and cosmetics.', items: utility },
    ];
  }

  // ── Rendering ───────────────────────────────────────────────────────
  let key = '';
  let flashId: string | null = null;
  const buyAll = BuyAllButton(state, purchases);

  function card(it: Item): HTMLElement {
    if (it.mystery) return mysteryCard(it.id, it.lockReason ?? '');
    const sold = it.state === 'owned' || it.state === 'maxed';
    const price = priceText(it.price, it.currency);
    const pips = it.pips
      ? h('div', { class: 'fx-prod__pips', aria: { label: `Tier ${it.pips.current} of ${it.pips.max}` } },
          ...Array.from({ length: it.pips.max }, (_, i) => h('span', { class: i < it.pips!.current ? 'on' : '' })))
      : null;

    let foot: HTMLElement;
    if (it.state === 'locked') {
      foot = h('div', { class: 'fx-prod__lock' }, h('span', { aria: { hidden: 'true' } }, '🔒'), it.lockReason ?? 'Locked');
    } else if (sold) {
      foot = h('div', { class: 'fx-prod__sold' }, it.state === 'owned' ? '✓ IN YOUR COLLECTION' : '★ FULLY UPGRADED');
    } else if (it.state === 'buy') {
      foot = h('button', { class: 'fx-prod__buy', type: 'button', dataset: { buy: it.id } },
        h('b', {}, it.buyLabel ?? 'BUY'), h('span', {}, price));
    } else {
      foot = h('div', { class: 'fx-prod__save', dataset: { save: it.id } },
        h('span', { class: 'fx-prod__save-bar' }, h('span', { class: 'fx-prod__save-fill' })),
        h('span', { class: 'fx-prod__save-text' }, ''));
    }

    return h('article', {
      class: `fx-prod is-${it.state}${flashId === it.id ? ' is-bought' : ''}`,
      dataset: { id: it.id },
      aria: { label: `${it.title}, ${sold ? (it.state === 'owned' ? 'owned' : 'maxed') : price}` },
    },
      h('div', { class: 'fx-prod__window' },
        ...windowArt(it.id, it.icon),
        pips,
        !sold ? h('span', { class: 'fx-prod__tag' }, price) : null,
        it.state === 'buy' ? h('span', { class: 'fx-prod__ribbon' }, 'READY') : null,
        sold ? h('span', { class: 'fx-prod__stamp' }, it.state === 'owned' ? 'SOLD' : 'MAXED') : null,
        it.stack ? h('span', { class: 'fx-prod__stack' }, `×${it.stack}`) : null,
      ),
      cardInfo(it.title,
        it.effect ? h('p', { class: 'fx-prod__effect' }, it.effect) : null,
        h('p', { class: 'fx-prod__desc' }, it.desc),
        it.note ? h('p', { class: 'fx-prod__note' }, it.note) : null),
      foot,
    );
  }

  function render(shelves: Shelf[]): void {
    const prevScroll = root.scrollTop;
    const nodes: HTMLElement[] = [];
    for (const s of shelves) {
      let items = s.items;
      if (prefs.filter === 'ready') items = items.filter((i) => i.state === 'buy');
      if (prefs.hideSold) items = items.filter((i) => i.state !== 'owned' && i.state !== 'maxed');
      // The table shelf stays up when a filter empties it: its picker is how
      // you flick on to a table that does have something.
      const picks = s.slug === 'tables' && state.shopSubTab !== 'chip';
      if (!items.length && !(picks && state.tables.length > 1)) continue;
      const ready = s.items.filter((i) => i.state === 'buy').length;
      nodes.push(h('section', { class: `fx-shelf fx-shelf--${s.slug}`, dataset: { shelf: s.slug } },
        h('div', { class: 'fx-shelf__sign' },
          h('h3', {}, s.title.toUpperCase()),
          ready ? h('span', { class: 'fx-shelf__count' }, `${ready} READY`) : null,
          h('p', {}, s.blurb),
          // Table upgrades: pick which table they're for.
          picks ? TablePicker(state, purchases).el : null,
          picks ? buyAll.el : null,
        ),
        h('div', { class: 'fx-shelf__items' }, ...(items.length ? items.map(card) : [
          h('p', { class: 'fx-shelf__none' }, prefs.filter === 'ready'
            ? `Nothing you can afford for Table ${state.activeTableId} yet.`
            : `Nothing left to buy for Table ${state.activeTableId}.`),
        ])),
        h('div', { class: 'fx-shelf__plank', aria: { hidden: 'true' } }),
      ));
    }
    if (!nodes.length) {
      nodes.push(h('div', { class: 'fx-shop__empty' },
        h('b', {}, prefs.filter === 'ready' ? 'NOTHING YOU CAN AFFORD YET' : 'SOLD OUT'),
        h('span', {}, prefs.filter === 'ready' ? 'Keep shuffling. Items appear here the moment you can buy them.' : 'You own everything on these shelves.'),
      ));
    }
    shelvesEl.replaceChildren(...nodes);
    if (prevScroll > 0) root.scrollTop = prevScroll;
  }

  /** Wallet, savings bars, tabs: cheap in-place updates every change. */
  function syncLive(shelves: Shelf[]): void {
    cashEl.textContent = formatMoney(state.cash);
    buyAll.sync();
    chipsEl.textContent = state.chipShop.chips.toLocaleString();
    for (const s of shelves) for (const it of s.items) {
      if (it.state !== 'poor') continue;
      const el = shelvesEl.querySelector<HTMLElement>(`[data-save="${it.id}"]`);
      if (!el) continue;
      const have = it.currency === 'chips' ? state.chipShop.chips : state.cash;
      const pct = Math.max(0, Math.min(1, have / Math.max(1, it.price)));
      (el.firstElementChild!.firstElementChild as HTMLElement).style.width = `${Math.floor(pct * 100)}%`;
      const text = `${Math.floor(pct * 100)}% · ${priceText(Math.max(0, it.price - have), it.currency)} more`;
      const t = el.lastElementChild as HTMLElement;
      if (t.textContent !== text) t.textContent = text;
    }
  }

  function sync(force = false): void {
    if (!FEATURES.chips && state.shopSubTab === 'chip') state.shopSubTab = 'cash';
    const chip = state.shopSubTab === 'chip';
    root.classList.toggle('is-chip', chip);
    signTitle.textContent = chip ? 'THE CHIP EXCHANGE' : 'THE PRO SHOP';
    signSub.textContent = chip
      ? 'Chips drop from Four of a Kinds, Straight Flushes, Royal Flushes and Moments. They survive prestige.'
      : 'Decks, tables and upgrades for the serious shuffler.';
    for (const id of ['cash', 'chip'] as ShopSubTab[]) {
      const on = state.shopSubTab === id;
      tabBtns[id].classList.toggle('is-on', on);
      tabBtns[id].setAttribute('aria-selected', String(on));
    }
    const shelves = chip ? chipShelves() : cashShelves(state, purchases, actions);
    const readyCount = shelves.reduce((n, s) => n + s.items.filter((i) => i.state === 'buy').length, 0);
    fReady.textContent = `CAN BUY (${readyCount})`;
    fAll.classList.toggle('is-on', prefs.filter === 'all');
    fReady.classList.toggle('is-on', prefs.filter === 'ready');
    fSold.classList.toggle('is-on', prefs.hideSold);
    fAll.setAttribute('aria-pressed', String(prefs.filter === 'all'));
    fReady.setAttribute('aria-pressed', String(prefs.filter === 'ready'));
    fSold.setAttribute('aria-pressed', String(prefs.hideSold));

    const k = JSON.stringify([state.shopSubTab, prefs, flashId, shelves]);
    if (force || k !== key) {
      key = k;
      render(shelves);
    }
    syncLive(shelves);
  }

  // One delegated listener: buttons are never re-bound per render.
  shelvesEl.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-buy]');
    if (!b || b.disabled) return;
    const id = b.dataset.buy!;
    const act = actions.get(id);
    if (!act) return;
    flashId = id;
    act();
    window.setTimeout(() => { if (flashId === id) { flashId = null; sync(); } }, 700);
    sync();
  });

  sync(true);
  const off = state.events.on('change', () => sync());
  const offCompact = compactCards(root);
  const pager = phonePager(root, {
    id: 'shop',
    shelves: {
      tables: ['▣', 'TABLE'],
      speed: ['⚡', 'SPEED'],
      // (Read each time the bar is drawn: a secret until the Floor Manager.)
      get rush(): [string, string] { return rushKnown(state) ? ['★', 'RUSH'] : [MYSTERY_ICON, MYSTERY_NAME]; },
      bag: ['♣', 'CHARMS'],
      boosters: ['×', 'BOOSTERS'],
      rebirth: ['↻', 'REBIRTH'],
      utility: ['⚙', 'UTILITY'],
    },
  });
  (root as { __cleanup?: () => void }).__cleanup = () => { off(); offCompact(); pager.off(); };
  return root;
}
