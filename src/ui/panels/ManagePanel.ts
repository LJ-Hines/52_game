/**
 * ManagePanel — "The Back Office".
 *
 *   Lucky Charms (Pit Boss, 6 tables): reward boxes to open, your charms,
 *     and which table each one is on (luckySlots per table).
 *   Cash out + platinum (Casino Manager, 10 tables): locked until then.
 *
 *   storefront header: pending / banked platinum, income multiplier
 *   Cash Out shelf: the big cash-out desk (progress to the next chip,
 *     what resets and what you keep)
 *   Platinum Upgrades shelf: product cards bought with platinum
 *
 * Rebuilds only when something on screen changes (never mid-click).
 */
import { staffTablesNeeded } from '../../game/visitors';
import { GameState } from '../../game/state';
import { Purchases } from '../../game/purchase';
import { SaveSystem } from '../../game/saveSystem';
import { h } from '../../utils/dom';
import { formatShort } from '../../utils/format';
import {
  ANGEL_CONFIG,
  ANGEL_UPGRADES,
  PLATINUM_MAX,
  nextPlatinumAtMs,
  angelUpgradeCost,
  computeAngelEffects,
  type AngelUpgradeDef,
} from '../../game/angelPrestige';
import { PaneFront, shelf, liveRender, compactCards } from '../paneKit';
import { FEATURES } from '../../game/features';
import { RARITIES, RARITY_ORDER, LUCKY_SLOTS, luckySlots, assignCharm, charmsOn, luckyMult, type LuckyCharm } from '../../game/challenges';
import { RewardBoxModal } from '../RewardBoxModal';
import { autoOwned, forgeOwned, forgeable, forgeCharms, forgeResult, FORGE_COST, AUTO_KINDS, type AutoKind } from '../../game/prestigePerks';

interface Deps {
  state: GameState;
  purchases: Purchases;
  saveSystem: SaveSystem;
}

const ICON: Record<string, string> = {
  marketing: '♛', operations: '⚙', velocity: '⚡', combo_unlock: '✦', combo_amp: '✚',
};

const pctText = (x: number): string => `${Math.round(x * 1000) / 10}%`;

export function ManagePanel(deps: Deps): HTMLElement {
  const { state, purchases, saveSystem } = deps;

  // Platinum opens with the Casino Manager; before that the office only
  // holds the Pit Boss's Lucky Charms.
  const plat = state.platinumUnlocked;
  const front = PaneFront({
    theme: 'office',
    title: 'THE BACK OFFICE',
    sub: plat
      ? 'Put your Lucky Charms on tables, and cash out your run for platinum chips that boost every payout forever.'
      : 'Your Lucky Charms from Pit Boss challenges. Put them on tables to boost their payouts. Cashing out opens with the Casino Manager.',
    purses: plat
      ? [
        { label: 'READY TO CASH OUT', icon: '♛', tone: 'silver' },
        { label: 'PLATINUM BANKED', icon: '♛', tone: 'chip' },
        { label: 'INCOME BOOST', icon: '×', tone: 'gold' },
      ]
      : [
        { label: 'LUCKY CHARMS', icon: '♣', tone: 'mint' },
        { label: 'ON TABLES', icon: '▣', tone: 'gold' },
        { label: 'BOXES TO OPEN', icon: '?', tone: 'chip' },
      ],
  });
  const host = h('div', { class: 'fx-pane__host' });
  const root = h('div', { class: 'view fx-pane view--manage' }, front.el, host);

  const pending = (): number => state.platinumPending;

  /** Progress up the platinum ladder this run (by run time): time left
   *  to the next chip, or null without a Casino Manager. */
  function nextChip(): { leftMs: number; pct: number; chips: number } | null {
    if (!state.staff.casino) return null;
    const chips = pending();
    const target = nextPlatinumAtMs(chips);
    if (target === null) return { leftMs: 0, pct: 1, chips };
    const ran = Date.now() - state.runStartedAt;
    const from = chips > 0 ? nextPlatinumAtMs(chips - 1)! : 0;
    return { leftMs: Math.max(0, target - ran), pct: Math.max(0, Math.min(1, (ran - from) / Math.max(1, target - from))), chips };
  }
  const clock = (ms: number): string => {
    const m = Math.ceil(ms / 60_000);
    return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
  };

  function effectLine(def: AngelUpgradeDef, lvl: number): string {
    const max = lvl >= def.maxLevel;
    if (def.describe) {
      if (def.maxLevel === 1) return def.describe(max ? 1 : 1);
      return max ? `${def.describe(lvl)} (max)` : `${def.describe(lvl)} → ${def.describe(lvl + 1)}`;
    }
    if (def.incomeMultPerLevel) {
      const now = def.incomeMultPerLevel * lvl, next = def.incomeMultPerLevel * (lvl + 1);
      return max ? `+${pctText(now)} income (max)` : `+${pctText(now)} → +${pctText(next)} income`;
    }
    if (def.autoIntervalCutPerLevel) {
      const c = def.autoIntervalCutPerLevel;
      const now = 1 - Math.pow(1 - c, lvl), next = 1 - Math.pow(1 - c, lvl + 1);
      return max ? `−${pctText(now)} wait (max)` : `−${pctText(now)} → −${pctText(next)} auto wait`;
    }
    if (def.comboCapBonusPerLevel) {
      const cap = computeAngelEffects(state.angel.levels, state.angel.angelsLifetime).comboCap;
      return max ? `Combo cap ×${cap.toFixed(0)}` : `Combo cap ×${cap.toFixed(0)} → ×${(cap + def.comboCapBonusPerLevel).toFixed(0)}`;
    }
    return `Level ${lvl} → ${lvl + 1}`;
  }

  function upgradeCard(def: AngelUpgradeDef): HTMLElement {
    const lvl = state.angel.levels[def.id] ?? 0;
    const c = purchases.canBuyAngelUpgrade(def.id);
    const maxed = lvl >= def.maxLevel;
    const st = maxed ? 'maxed' : c.locked ? 'locked' : c.ok ? 'buy' : 'poor';
    const cost = maxed ? 0 : angelUpgradeCost(def, lvl);
    const pips = def.maxLevel <= 12
      ? h('div', { class: 'fx-prod__pips' }, ...Array.from({ length: def.maxLevel }, (_, i) => h('span', { class: i < lvl ? 'on' : '' })))
      : null;
    let foot: HTMLElement;
    if (st === 'maxed') foot = h('div', { class: 'fx-prod__sold' }, '★ FULLY UPGRADED');
    else if (st === 'locked') foot = h('div', { class: 'fx-prod__lock' }, h('span', { aria: { hidden: 'true' } }, '🔒'), c.reason ?? 'Locked');
    else if (st === 'buy') foot = h('button', { class: 'fx-prod__buy', type: 'button', dataset: { buy: def.id } }, h('b', {}, 'BUY'), h('span', {}, `♛ ${cost}`));
    else foot = h('div', { class: 'fx-prod__lock' }, h('span', { aria: { hidden: 'true' } }, '♛'),
      `Need ${cost} platinum (you have ${formatShort(state.angel.angelsBanked)})`);
    return h('article', { class: `fx-prod is-${st}`, dataset: { id: def.id } },
      h('div', { class: 'fx-prod__window' },
        h('span', { class: 'fx-prod__icon', aria: { hidden: 'true' } }, def.icon ?? ICON[def.id] ?? '♛'),
        pips,
        !maxed ? h('span', { class: 'fx-prod__tag' }, `♛ ${cost}`) : null,
        st === 'buy' ? h('span', { class: 'fx-prod__ribbon' }, 'READY') : null,
        maxed ? h('span', { class: 'fx-prod__stamp' }, 'MAXED') : null,
        def.maxLevel > 12 ? h('span', { class: 'fx-prod__stack' }, `LV ${lvl}/${def.maxLevel}`) : null,
      ),
      h('h3', { class: 'fx-prod__title' }, def.name),
      h('p', { class: 'fx-prod__effect' }, effectLine(def, lvl)),
      h('p', { class: 'fx-prod__desc' }, def.desc),
      foot,
    );
  }

  // ── Lucky Charms ─────────────────────────────────────────────────────
  const rarityRank = (c: LuckyCharm): number => RARITY_ORDER.indexOf(c.rarity);
  const sortCharms = (a: LuckyCharm, b: LuckyCharm): number => rarityRank(b) - rarityRank(a) || a.id - b.id;
  const pctOf = (r: LuckyCharm['rarity']): string => `+${Math.round(RARITIES[r].bonus * 100)}%`;

  function charmChip(c: LuckyCharm, removable: boolean): HTMLElement {
    const d = RARITIES[c.rarity];
    return h('div', { class: `fx-charm is-${c.rarity}`, style: { '--rc': d.color }, title: `${d.label} · ${d.name} · ${pctOf(c.rarity)} table payouts` },
      h('span', { class: 'fx-charm__glyph', aria: { hidden: 'true' } }, d.icon),
      h('span', { class: 'fx-charm__txt' }, h('b', {}, d.name), h('small', {}, `${d.label.toUpperCase()} · ${pctOf(c.rarity)}`)),
      removable ? h('button', { class: 'fx-charm__x', type: 'button', title: 'Take it off this table', dataset: { unassign: String(c.id) } }, '✕') : null,
    );
  }

  function charmsBoard(): HTMLElement {
    const boxes = state.pit.boxes;
    const free = state.pit.charms.filter((c) => c.tableId === null).sort(sortCharms);
    const openSlots = state.tables.reduce((n, t) => n + Math.max(0, luckySlots(state, t.id) - charmsOn(state, t.id).length), 0);
    const tables = state.tables.map((t) => {
      const on = charmsOn(state, t.id).sort(sortCharms);
      const bonus = luckyMult(state, t.id) - 1;
      return h('div', { class: 'fx-ltable' + (on.length ? ' is-on' : '') },
        h('div', { class: 'fx-ltable__head' }, h('b', {}, `TABLE ${t.id}`), h('span', {}, bonus > 0 ? `+${Math.round(bonus * 100)}% payouts` : 'no charms')),
        h('div', { class: 'fx-ltable__slots' },
          ...on.map((c) => charmChip(c, true)),
          ...Array.from({ length: Math.max(0, luckySlots(state, t.id) - on.length) }, () => h('div', { class: 'fx-ltable__empty' }, 'EMPTY SLOT')),
        ),
      );
    });
    const tableOptions = (c: LuckyCharm): HTMLElement => h('select', { class: 'fx-charm__pick', dataset: { assign: String(c.id) }, aria: { label: 'Put this charm on a table' } },
      h('option', { value: '' }, 'PUT ON TABLE…'),
      ...state.tables.map((t) => {
        const full = charmsOn(state, t.id).length >= luckySlots(state, t.id);
        return h('option', { value: String(t.id), disabled: full }, `Table ${t.id}${full ? ' (full)' : ''}`);
      }),
    );
    return h('div', { class: 'fx-lucky' },
      h('div', { class: 'fx-lucky__top' },
        boxes
          ? h('div', { class: 'fx-lucky__boxes' },
            h('i', { class: 'fx-boxicon is-gold', aria: { hidden: 'true' } }),
            h('span', {}, `${boxes} reward box${boxes === 1 ? '' : 'es'} to open`),
            h('button', { class: 'fx-hire__yes', type: 'button', dataset: { openBoxes: '1' } }, 'OPEN'))
          : h('div', { class: 'fx-lucky__boxes is-empty' }, h('span', {}, 'No boxes to open. Beat a Pit Boss challenge to win one.')),
        free.length && openSlots
          ? h('button', { class: 'fx-lucky__auto', type: 'button', dataset: { auto: '1' }, title: 'Fill empty slots with your best charms, busiest tables first' }, 'AUTO-PLACE BEST')
          : null,
      ),
      forgeOwned(state) ? forgeBar() : null,
      h('div', { class: 'fx-lucky__cols' },
        h('div', { class: 'fx-lucky__inv' },
          h('small', { class: 'fx-lucky__cap' }, `NOT ON A TABLE (${free.length})`),
          free.length
            ? h('div', { class: 'fx-lucky__list' }, ...free.map((c) => h('div', { class: 'fx-lucky__row' }, charmChip(c, false), tableOptions(c))))
            : h('p', { class: 'fx-lucky__none' }, state.pit.charms.length ? 'Every charm is on a table.' : 'No charms yet. Open a reward box to get one.'),
        ),
        h('div', { class: 'fx-lucky__tables' },
          h('small', { class: 'fx-lucky__cap' }, 'TABLES · BUY MORE SLOTS PER TABLE IN THE SHOP'),
          h('div', { class: 'fx-lucky__grid' }, ...tables),
        ),
      ),
    );
  }

  /** Charm Forge: 3 free charms of a rarity → 1 of the next rarity. */
  function forgeBar(): HTMLElement {
    return h('div', { class: 'fx-forge' },
      h('b', { class: 'fx-forge__title' }, '⚒ CHARM FORGE'),
      h('span', { class: 'fx-forge__hint' }, `${FORGE_COST} charms that aren't on a table → 1 of the next rarity`),
      h('div', { class: 'fx-forge__row' }, ...RARITY_ORDER.filter((r) => forgeResult(r)).map((r) => {
        const have = forgeable(state, r).length;
        const next = forgeResult(r)!;
        return h('button', {
          class: 'fx-forge__btn', type: 'button', disabled: have < FORGE_COST, dataset: { forge: r },
          style: { '--rc': RARITIES[r].color, '--nc': RARITIES[next].color },
          title: have < FORGE_COST ? `Need ${FORGE_COST} free ${RARITIES[r].label} charms (you have ${have})` : `Forge ${FORGE_COST} ${RARITIES[r].label} into 1 ${RARITIES[next].label}`,
        }, h('span', {}, `${FORGE_COST}× ${RARITIES[r].label.toUpperCase()}`), h('i', { aria: { hidden: 'true' } }, '→'), h('b', {}, RARITIES[next].label.toUpperCase()), h('small', {}, `${have} free`));
      })),
    );
  }

  /** Fill empty slots with the best free charms, highest-earning tables first. */
  function autoPlace(): void {
    const free = state.pit.charms.filter((c) => c.tableId === null).sort(sortCharms);
    const tables = state.tables.slice().sort((a, b) => b.bestShuffleGain - a.bestShuffleGain);
    for (const t of tables) {
      while (free.length && charmsOn(state, t.id).length < luckySlots(state, t.id)) assignCharm(state, free.shift()!.id, t.id);
    }
  }

  function lockedOffice(): HTMLElement {
    return h('div', { class: 'fx-lucky__locked' },
      h('span', { aria: { hidden: 'true' } }, '🔒'),
      h('div', {},
        h('b', {}, 'CASH OUT & PLATINUM'),
        h('span', {}, `Hire the Casino Manager (${staffTablesNeeded(state, 'casino')} tables, you have ${state.tables.length}) to cash out your run for platinum chips.`)),
    );
  }

  function cashDesk(): HTMLElement {
    const p = pending();
    const eff = computeAngelEffects(state.angel.levels, state.angel.angelsLifetime);
    const after = computeAngelEffects(state.angel.levels, state.angel.angelsLifetime + p);
    return h('div', { class: 'fx-desk' },
      h('div', { class: 'fx-desk__main' },
        h('div', { class: 'fx-desk__chip', aria: { hidden: 'true' } }, '♛'),
        h('div', { class: 'fx-desk__copy' },
          h('b', { class: 'fx-desk__big' }, p > 0 ? `+${formatShort(p)} PLATINUM` : 'NOTHING TO CASH OUT YET'),
          h('span', {}, p > 0
            ? `Income ×${eff.incomeMult.toFixed(2)} → ×${after.incomeMult.toFixed(2)} after cashing out.`
            : state.staff.casino ? 'Your first platinum chip comes 30 minutes into the run.' : 'Hire the Casino Manager this run to earn platinum.'),
          h('span', { class: 'fx-prod__meter' },
            h('span', { class: 'fx-prod__meter-bar' }, h('span', { class: 'fx-prod__meter-fill fx-desk__fill' })),
            h('span', { class: 'fx-prod__meter-text fx-desk__next' }, '')),
        ),
        h('button', { class: 'fx-desk__btn', type: 'button', disabled: p <= 0, dataset: { cashout: '1' } },
          p > 0 ? `CASH OUT · +${formatShort(p)} ♛` : 'NOT YET'),
      ),
      (() => {
        const n = state.angel.cashOuts ?? 0;
        const next = Object.values(ANGEL_UPGRADES).filter((d) => d.cashOuts && d.cashOuts > n).sort((a, b) => a.cashOuts! - b.cashOuts!)[0];
        return h('div', { class: 'fx-desk__count' },
          h('b', {}, `CASH-OUTS: ${n}`),
          h('span', {}, next ? `Next unlock at ${next.cashOuts}: ${next.name}` : 'Every head start is unlocked.'));
      })(),
      h('div', { class: 'fx-desk__lists' },
        h('div', {}, h('b', {}, 'RESETS'), h('span', {}, 'Cash, tables, decks, charms, shop upgrades, consumables')),
        h('div', {}, h('b', {}, 'YOU KEEP'), h('span', {}, 'Platinum, Lucky Charms (they come off the tables), achievements, hand upgrades, the hand collection, archive' + (FEATURES.chips ? ', chips' : ''))),
      ),
    );
  }

  const view = liveRender({
    state, root, host,
    key: () => JSON.stringify([
      plat ? [pending(), state.angel.angelsBanked, state.angel.levels,
        Object.keys(ANGEL_UPGRADES).map((id) => purchases.canBuyAngelUpgrade(id).ok)] : 0,
      state.pit.charms.map((c) => [c.id, c.tableId]), state.pit.boxes, state.tables.length, state.pit.slotsBought, state.tables.map((t) => t.luckySlots),
      state.angel.cashOuts ?? 0, state.autoDesk,
    ]),
    render: () => [
      shelf({
        slug: 'lucky', title: 'Lucky Charms',
        blurb: `Won from Pit Boss reward boxes. Each adds +2% (Common) up to +10% (Legendary) to one table's payouts. Each table holds ${LUCKY_SLOTS} or more (Lucky Slot in the Shop adds one to a table).`,
        badge: state.pit.charms.length ? `${state.pit.charms.length} CHARM${state.pit.charms.length === 1 ? '' : 'S'}` : null,
        body: charmsBoard(), layout: 'free',
      }),
      ...(plat ? officeShelves() : [shelf({ slug: 'office', title: 'Cash Out', body: lockedOffice(), layout: 'free' })]),
    ],
    live: () => {
      if (!plat) {
        const on = state.pit.charms.filter((c) => c.tableId !== null).length;
        front.setPurse(0, String(state.pit.charms.length));
        front.setPurse(1, String(on));
        front.setPurse(2, String(state.pit.boxes));
        return;
      }
      liveOffice();
    },
  });

  function officeShelves(): HTMLElement[] {
    const defs = (sh: 'boost' | 'start' | 'perk'): AngelUpgradeDef[] => Object.values(ANGEL_UPGRADES).filter((d) => (d.shelf ?? 'boost') === sh);
    const ready = (list: AngelUpgradeDef[]): string | null => {
      const n = list.filter((d) => purchases.canBuyAngelUpgrade(d.id).ok).length;
      return n ? `${n} READY` : null;
    };
    const owned = AUTO_KINDS.filter((k) => autoOwned(state, k));
    return [
      shelf({ slug: 'office', title: 'Cash Out', blurb: 'Bank your run: everything resets, platinum stays for good.', body: cashDesk(), layout: 'free' }),
      shelf({
        slug: 'office', title: 'Platinum Upgrades',
        blurb: 'Permanent upgrades bought with banked platinum.',
        badge: ready(defs('boost')),
        body: defs('boost').map(upgradeCard),
      }),
      shelf({
        slug: 'office', title: 'Run Head Starts',
        blurb: `Each cash-out unlocks the next one to buy with platinum, so every run starts faster. Cash-outs so far: ${state.angel.cashOuts ?? 0}.`,
        badge: ready(defs('start')),
        body: defs('start').map(upgradeCard),
      }),
      ...(owned.length ? [shelf({ slug: 'office', title: 'Automation', blurb: 'Switch the Automation Desk jobs you own on or off.', body: autoToggles(owned), layout: 'free' })] : []),
      shelf({
        slug: 'office', title: 'Casino Perks',
        blurb: 'Extras for the Pit Boss, the jackpot and hot tables.',
        badge: ready(defs('perk')),
        body: defs('perk').map(upgradeCard),
      }),
    ];
  }

  const AUTO_LABEL: Record<AutoKind, [string, string]> = {
    tips: ['TIP RUNS', 'Floor Manager empties full tip jars'],
    decks: ['DECK BUYER', 'Buys the cheapest deck when it costs ≤ 25% of your cash'],
    pit: ['PIT BOSS RUNS', 'Starts challenges, opens boxes, places charms'],
    tables: ['FLOOR EXPANSION', 'Buys the next table as soon as you can afford it'],
    shop: ['SHOP STEWARD', 'Buys Pro Shop upgrades costing ≤ 50% of your cash'],
    upgrades: ['RENOVATIONS', 'Upgrades full tables (Three of a Kind charm) at ≤ 50% of your cash'],
  };
  function autoToggles(owned: AutoKind[]): HTMLElement {
    return h('div', { class: 'fx-auto-desk' }, ...owned.map((k) => {
      const on = state.autoDesk[k];
      return h('button', { class: `fx-auto-desk__btn${on ? ' is-on' : ''}`, type: 'button', aria: { pressed: String(on) }, dataset: { autoToggle: k } },
        h('i', { aria: { hidden: 'true' } }),
        h('span', {}, h('b', {}, AUTO_LABEL[k][0]), h('small', {}, AUTO_LABEL[k][1])),
        h('em', {}, on ? 'ON' : 'OFF'));
    }));
  }
  function liveOffice(): void {
    {
      const eff = computeAngelEffects(state.angel.levels, state.angel.angelsLifetime);
      front.setPurse(0, formatShort(pending()));
      front.setPurse(1, formatShort(state.angel.angelsBanked), `Lifetime: ${formatShort(state.angel.angelsLifetime)}`);
      front.setPurse(2, `×${eff.incomeMult.toFixed(2)}`, `Includes +${Math.round(eff.bankedBonus * 100)}% from platinum earned (+${Math.round(ANGEL_CONFIG.BONUS_PER_CHIP * 100)}% per chip, ever)`);
      const n = nextChip();
      const fill = host.querySelector<HTMLElement>('.fx-desk__fill');
      if (fill) fill.style.width = `${Math.floor((n?.pct ?? 0) * 100)}%`;
      const txt = host.querySelector<HTMLElement>('.fx-desk__next');
      const t = !n ? `Hire the Casino Manager, then platinum grows with run time: 30m → 1 · 1h → 2 · 3h → 3 · 6h → 4 · 12h → 5`
        : n.chips >= PLATINUM_MAX ? `Platinum maxed for this run (${PLATINUM_MAX}). Cash out whenever you're ready.`
        : `Platinum ${n.chips + 1} of ${PLATINUM_MAX} in ${clock(n.leftMs)} (run time, keeps counting while you're away)`;
      if (txt && txt.textContent !== t) txt.textContent = t;
    }
  }

  host.addEventListener('change', (e) => {
    const sel = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-assign]');
    if (!sel || !sel.value) return;
    assignCharm(state, Number(sel.dataset.assign), Number(sel.value));
  });
  host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const un = t.closest<HTMLElement>('[data-unassign]');
    if (un) { assignCharm(state, Number(un.dataset.unassign), null); return; }
    if (t.closest('[data-auto]')) { autoPlace(); return; }
    const tog = t.closest<HTMLElement>('[data-auto-toggle]');
    if (tog) { const k = tog.dataset.autoToggle as AutoKind; state.autoDesk[k] = !state.autoDesk[k]; state.markChanged(); return; }
    const fg = t.closest<HTMLButtonElement>('[data-forge]');
    if (fg && !fg.disabled) {
      const made = forgeCharms(state, fg.dataset.forge as LuckyCharm['rarity']);
      if (made) state.events.emit('toast', { message: `⚒ FORGED · ${RARITIES[made.rarity].label.toUpperCase()} ${RARITIES[made.rarity].name} (+${Math.round(RARITIES[made.rarity].bonus * 100)}%)`, variant: 'success' });
      return;
    }
    if (t.closest('[data-open-boxes]')) {
      if (!document.querySelector('.fx-case')) document.body.appendChild(RewardBoxModal({ state }));
      return;
    }
    const buy = t.closest<HTMLElement>('[data-buy]');
    if (buy) {
      if (purchases.buyAngelUpgrade(buy.dataset.buy!)) {
        const id = buy.dataset.buy!;
        requestAnimationFrame(() => host.querySelector(`.fx-prod[data-id="${id}"]`)?.classList.add('is-flash'));
      }
      return;
    }
    const co = t.closest<HTMLButtonElement>('[data-cashout]');
    if (co && !co.disabled) {
      const p = pending();
      if (p > 0 && confirm(
        `Cash out for ${p} platinum chip${p === 1 ? '' : 's'}?\n\n` +
        'This resets your run (cash, tables, decks, shop upgrades).\n' +
        'Achievements, hand upgrades and lifetime stats are kept.',
      )) {
        purchases.cashOut();
        saveSystem.save();
      }
    }
  });

  const offCompact = compactCards(root);
  (root as { __cleanup?: () => void }).__cleanup = () => { view.off(); offCompact(); };
  return root;
}
