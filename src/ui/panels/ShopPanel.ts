/**
 * ShopPanel: the Shop tab, a price list under a striped awning.
 *
 *   ┌ awning ──────── THE PRO SHOP ─────────────────────┐
 *   │ TABLE 12  (1) │ ◀ TABLE 12 ▶   [ BUY ALL ]        │
 *   │ CASINO        │ picture  name, now → next   [BUY] │
 *   │ RUSH HOUR (3) │ picture  name, now → next   [BUY] │
 *   └───────────────┴───────────────────────────────────┘
 *   signs down the side pick the section; the number on a sign is how many
 *   things in there you can afford right now.
 *
 * Each row is a product card (productCard.ts) laid flat by shop.css. On
 * phones, tapping a row opens the whole card as a pop-up; its BUY button
 * buys straight from the list.
 *
 * Cards are rebuilt only when something they show changes (affordability,
 * level, price…). Savings bars update in place every tick,
 * so a button is never swapped out between press and release.
 */
import { FEATURES } from '../../game/features';
import { GameState, type ShopSubTab } from '../../game/state';
import { Purchases } from '../../game/purchase';
import { h } from '../../utils/dom';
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
import { compactCards } from '../paneKit';
import { productCard, syncSaving } from '../productCard';
import { Storefront, storeSection } from '../storefront';
import { windowArt } from '../art/cardArt';
import { NewMarks } from '../newMarks';

interface Deps {
  state: GameState;
  purchases: Purchases;
}

/** A section's sign: [name, whose picture it wears, that item's plain symbol]. */
type Sign = readonly [string, string, string];

export function ShopPanel(deps: Deps): HTMLElement {
  const { state, purchases } = deps;

  // ── Static frame ────────────────────────────────────────────────────
  const store = Storefront({ id: 'shop', cls: 'fx-shop', title: '', label: 'Shop sections', onOpen: () => sync(true) });
  const { root, counter: shelvesEl } = store;
  const news = NewMarks(state, 'shop');
  const idsOf = (s?: Shelf): string[] => s?.items.map((i) => i.id) ?? [];

  function signOf(s: Shelf): Sign {
    switch (s.slug) {
      case 'tables': return [`TABLE ${state.activeTableId}`, 'line', '▣'];
      case 'speed': return ['CASINO', 'table', '▦'];
      case 'rush': return rushKnown(state) ? ['RUSH HOUR', 'rush_boost', '★'] : [MYSTERY_NAME, '', MYSTERY_ICON];
      case 'bag': return ['CHARMS', '', '♣'];
      default: return [s.title.toUpperCase(), '', s.items[0]?.icon ?? '♟'];
    }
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

  /** Finished items go to the end of the list, but only when a list is opened:
   *  a row that jumped away as you bought its last level would put the next
   *  one under your finger. */
  let sunkFor = '';
  const sunk = new Set<string>();
  const done = (i: Item): boolean => i.state === 'owned' || i.state === 'maxed';
  function sink(shelves: Shelf[]): void {
    const at = `${state.shopSubTab}/${store.open()}/${state.activeTableId}`;
    if (at === sunkFor) return;
    sunkFor = at;
    sunk.clear();
    for (const s of shelves) for (const i of s.items) if (done(i)) sunk.add(i.id);
  }

  /** Every section is drawn, so tours and news can find what they point at;
   *  only the open one shows. */
  function render(shelves: Shelf[]): void {
    const prevScroll = root.scrollTop;
    shelvesEl.replaceChildren(...shelves.map((s) => {
      const items = [...s.items].sort((a, b) => Number(sunk.has(a.id)) - Number(sunk.has(b.id)));
      const picks = s.slug === 'tables';
      return storeSection({
        slug: s.slug, title: s.title, open: s.slug === store.open(),
        // Table upgrades: pick which table they're for.
        ...(picks ? { head: [TablePicker(state, purchases).el, buyAll.el] } : { about: s.blurb }),
        body: h('div', { class: 'fx-store__rows' }, ...items.map((it) => productCard(it, { flash: flashId === it.id, fresh: news.has(it.id) }))),
      });
    }));
    if (prevScroll > 0) root.scrollTop = prevScroll;
  }

  function renderSigns(shelves: Shelf[]): void {
    const chip = state.shopSubTab === 'chip';
    store.setSigns(shelves.map((s) => {
      const [name, art, icon] = signOf(s);
      const ready = s.items.filter((i) => i.state === 'buy').length;
      return { slug: s.slug, name, art: () => windowArt(art, icon), ready, fresh: s.slug !== store.open() && news.count(idsOf(s)) > 0, label: ready ? `${name}, ${ready} you can buy` : name };
    }),
    // Chip shop parked for now (FEATURES.chips).
    () => (FEATURES.chips ? [h('button', { class: 'fx-store__sign fx-store__swap', type: 'button', onClick: () => setTab(chip ? 'cash' : 'chip') },
      h('span', { class: 'fx-store__pic', aria: { hidden: 'true' } }, ...windowArt('', chip ? '◆' : '♟')),
      h('b', {}, chip ? 'CASH SHOP' : `CHIPS ${state.chipShop.chips.toLocaleString()}`))] : []),
    [chip, state.chipShop.chips]);
  }

  function setTab(id: ShopSubTab): void {
    state.shopSubTab = id;
    state.markChanged();
  }

  /** Savings bars: cheap in-place updates every change. */
  function syncLive(shelves: Shelf[]): void {
    buyAll.sync();
    for (const s of shelves) for (const it of s.items) {
      if (it.state !== 'poor') continue;
      const el = shelvesEl.querySelector<HTMLElement>(`[data-save="${it.id}"]`);
      if (el) syncSaving(el, it, it.currency === 'chips' ? state.chipShop.chips : state.cash);
    }
  }

  function sync(force = false): void {
    if (!FEATURES.chips && state.shopSubTab === 'chip') state.shopSubTab = 'cash';
    const chip = state.shopSubTab === 'chip';
    root.classList.toggle('is-chip', chip);
    store.setTitle(chip ? 'THE CHIP EXCHANGE' : 'THE PRO SHOP');
    const shelves = chip ? chipShelves() : cashShelves(state, purchases, actions);
    // Opened from the menu's count: start on the first section with something new.
    if (!key) {
      const first = shelves.find((s) => news.count(idsOf(s)) > 0);
      if (first && !news.count(idsOf(shelves.find((s) => s.slug === store.open())))) store.startOn(first.slug);
    }
    renderSigns(shelves);
    news.look(store.open(), idsOf(shelves.find((s) => s.slug === store.open())));
    sink(shelves);

    const k = JSON.stringify([state.shopSubTab, store.open(), flashId, news.key(), shelves]);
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
  const offCompact = compactCards(root, { through: '.fx-prod__buy' });
  (root as { __cleanup?: () => void }).__cleanup = () => { off(); offCompact(); news.off(); store.off(); };
  return root;
}
