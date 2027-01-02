/**
 * HandUpgradesPanel — "The Workshop": every Hand Upgrade row under signs
 * (storefront.ts): ALL, then one sign per rarity.
 *
 * The same module exports a compact `HandUpgradesRail` used in the
 * Game-tab sidebar — that one is intentionally NOT sectioned (saves
 * vertical space; the rail is for quick reference).
 */
import { payoutMult, type GameState } from '../../game/state';
import { MYSTERY_ICON, MYSTERY_NAME, handUpgradesHint, handUpgradesKnown } from '../../game/mysteries';
import {
  HAND_UPGRADE_ROWS,
  HAND_UPGRADE_GROUPS,
  ensureRow,
  rowCurrentValue,
  rowBaseValue,
  effectiveRowMult,
  handTypeForRow,
  type HandUpgradeRowDef,
  type RowValueContext,
  REBIRTH_BONUS_PER_LEVEL,
} from '../../game/handUpgrades';
import { handUpgradesOn } from '../../game/visitors';
import { ANGEL_UPGRADES, computeAngelEffects } from '../../game/angelPrestige';
import { chipBoosterMult } from '../../game/chipShop';
import { charmMult } from '../../game/tables';
import { achievementHandMults, achievementPayoutMult, flushMasterBonuses } from '../../game/achievementBonuses';
import { setHandMults } from '../../game/sets';
import { h, replaceChildren } from '../../utils/dom';
import { liveRender, compactCards, popWindow } from '../paneKit';
import { Storefront, storeSection, sumBox, setSum } from '../storefront';
import { handArt, windowArt } from '../art/cardArt';
import { formatMoney, formatShort } from '../../utils/format';
import type { HandType } from '../../core/types';

/**
 * Build a value-computation context from the current GameState snapshot.
 *
 * The chip-booster and casino multipliers are inlined here per-row when
 * we call `rowCurrentValue`, so the context returned needs a way to
 * resolve them per hand type — but RowValueContext only carries a single
 * number for each. We pre-resolve them per row at the call site instead;
 * this base context carries the rest of the (per-row-invariant) state.
 */
function buildBaseCtx(state: GameState): Omit<RowValueContext, 'payoutMult' | 'chipBoosterMult' | 'casinoBonusMult' | 'achievementMult'> {
  const angel = computeAngelEffects(state.angel.levels, state.angel.angelsLifetime);
  return {
    // Resting tiers don't pay, so what a hand pays is worked out without them.
    bag: state.handUpgrades,
    flushBonusBySuit: flushMasterBonuses(state),
    angelIncomeMult: angel.incomeMult,
  };
}

/** Resolve the full RowValueContext for a specific row id. The chip and
 *  casino multipliers depend on this row's hand type, so we lazily fetch
 *  them per-row here rather than precomputing all 9 hand types up-front. */
function ctxForRow(
  state: GameState,
  base: Omit<RowValueContext, 'payoutMult' | 'chipBoosterMult' | 'casinoBonusMult' | 'achievementMult'>,
  rowId: string,
): RowValueContext {
  const meta = handTypeForRow(rowId);
  if (!meta) {
    return { ...base, payoutMult: 1, chipBoosterMult: 1, casinoBonusMult: 1, achievementMult: 1 };
  }
  const casinoOwnerTier = state.achievementTiers['casino_owner'] ?? 0;
  return {
    ...base,
    payoutMult: payoutMult(state.activeTable, meta.type),
    chipBoosterMult: chipBoosterMult(state.chipShop.handBoosters, meta.type),
    // A flush row is all one suit, so a table of that suit pays it in full.
    casinoBonusMult: charmMult(state.activeTable.charms, meta.type, casinoOwnerTier, meta.suit ? [{ suit: meta.suit }] : undefined),
    achievementMult: achievementPayoutMult(state)
      * (achievementHandMults(state)[meta.type] ?? 1) * (setHandMults(state)[meta.type] ?? 1),
  };
}

interface Props { state: GameState; }

const GROUP_LABEL: Record<string, string> = { rare: 'RARE', flush: 'FLUSH', standard: 'COMMON' };
const fmtInt = (n: number): string => Math.floor(n).toLocaleString('en-US');
const multText = (m: number): string => (m >= 100 ? `×${formatShort(m)}` : `×${m.toFixed(2)}`);

/** Every hit this row has counted (since its last rebirth): the targets of
 *  each tier already passed plus the progress toward the next one. */
function rowHits(def: HandUpgradeRowDef, st: { tier: number; progress: number }): number {
  const tg = def.targetGrowth > 1 ? def.targetGrowth : 1.5;
  let t = def.initialTarget, sum = 0;
  for (let i = 0; i < st.tier && i < 400; i++) {
    sum += t;
    t = Math.max(t + 1, Math.round(t * tg));
  }
  return sum + st.progress;
}

interface Bonus { label: string; value: string; tip: string; tone: string }

/** Bonuses that change this row's payout right now (beyond its tier). */
function bonusesFor(state: GameState, def: HandUpgradeRowDef, ctx: RowValueContext): Bonus[] {
  const out: Bonus[] = [];
  const meta = handTypeForRow(def.id);
  const st = ensureRow(state.handUpgrades, def.id);
  if ((st.rebirthCount ?? 0) > 0) {
    const m = Math.pow(REBIRTH_BONUS_PER_LEVEL, st.rebirthCount ?? 0);
    out.push({ label: 'REBIRTH', value: multText(m), tip: `Reborn ${st.rebirthCount}× — permanent boost`, tone: 'plum' });
  }
  if (ctx.angelIncomeMult > 1.0001) {
    out.push({ label: 'PLATINUM', value: multText(ctx.angelIncomeMult), tip: 'Platinum chips boost every payout', tone: 'silver' });
  }
  if (meta?.type === 'Flush' && meta.suit && (ctx.flushBonusBySuit[meta.suit] ?? 0) > 0) {
    out.push({ label: 'FLUSH MASTER', value: `+$${ctx.flushBonusBySuit[meta.suit]}`, tip: `Flush Master ${meta.suit} achievement`, tone: 'gold' });
  }
  if (ctx.payoutMult > 1) out.push({ label: `TABLE ${state.activeTableId} PAYOUT`, value: multText(ctx.payoutMult), tip: 'The payout upgrade on the table you last sat at', tone: 'mint' });
  if (ctx.achievementMult > 1.0001) {
    out.push({ label: 'ACHIEVEMENTS', value: multText(ctx.achievementMult), tip: 'Payout bonuses from the Achievements tab', tone: 'gold' });
  }
  if (ctx.chipBoosterMult > 1.0001) out.push({ label: 'CHIP BOOSTER', value: multText(ctx.chipBoosterMult), tip: 'Chip shop booster', tone: 'blue' });
  if (ctx.casinoBonusMult > 1.0001) {
    out.push({ label: `TABLE ${state.activeTableId} TYPE`, value: multText(ctx.casinoBonusMult), tip: 'What the table you last sat at has been upgraded to', tone: 'red' });
  }
  return out;
}

/** Short names for the signs, and the hand whose picture each wears. */
const SIGN: Record<string, string> = { rare: 'RARE', flush: 'FLUSHES', standard: 'COMMON' };
const SIGN_ART: Record<string, HandType> = { rare: 'Royal Flush', flush: 'Flush', standard: 'One Pair' };

/**
 * HandUpgradesPanel — "The Workshop", laid out like the Shop:
 *   ALL                     one thin line for each of the 12 hands.
 *   RARE, FLUSHES, COMMON   the same hands, four at a time, with what the
 *                           next tier pays and any bonuses on them.
 * Bars and counts update in place; a row is swapped on a tier-up or a
 * payout change and flashes TIER UP!. On phones, tapping a line opens it.
 */
export function HandUpgradesPanel({ state }: Props): HTMLElement {
  const on = (): boolean => handUpgradesOn(state);
  /** What the tab is called while it's locked: a secret until the first cash-out. */
  const lockedName = (): string => handUpgradesKnown(state) ? ANGEL_UPGRADES.hand_upgrades!.name : MYSTERY_NAME;
  const store = Storefront({
    id: 'upgrades', cls: 'fx-pane view--upgrades', title: 'THE WORKSHOP', label: 'Hand upgrades',
    onOpen: () => view.refresh(true),
  });
  const { root, counter: host } = store;

  interface Row {
    def: HandUpgradeRowDef;
    tier: number;
    rebirths: number;
    frac: number;
    progress: number;
    target: number;
    hits: number;
    mult: number;
    paysN: number;
    pays: string;
    next: string;
    bonuses: Bonus[];
  }

  function model(): Row[] {
    const baseCtx = buildBaseCtx(state);
    return HAND_UPGRADE_ROWS.map((def) => {
      const st = ensureRow(state.handUpgrades, def.id);
      const ctx = ctxForRow(state, baseCtx, def.id);
      const boosted = rowCurrentValue(def.id, ctx);
      return {
        def,
        tier: st.tier,
        rebirths: st.rebirthCount ?? 0,
        frac: Math.min(1, st.progress / Math.max(1, st.target)),
        progress: st.progress,
        target: st.target,
        hits: rowHits(def, st),
        mult: effectiveRowMult(st),
        paysN: boosted,
        pays: formatMoney(boosted),
        next: formatMoney(boosted * def.valueGrowth),
        bonuses: bonusesFor(state, def, ctx),
      };
    });
  }

  const head = (): HTMLElement[] => [
    sumBox('close', 'NEXT TIER-UP'), sumBox('tiers', 'TOTAL TIERS', 'is-extra'),
  ];
  const groups = HAND_UPGRADE_GROUPS.filter((g) => HAND_UPGRADE_ROWS.some((r) => r.group === g.id));

  function lockedBox(): HTMLElement {
    return h('div', { class: 'fx-lucky__locked' },
      h('span', { class: 'fx-lucky__what', aria: { hidden: 'true' } }, MYSTERY_ICON),
      h('div', {}, h('b', {}, lockedName()), h('span', {}, `🔒 ${handUpgradesHint(state)}`)));
  }

  // ── Upgrade rows ────────────────────────────────────────────────────
  /** When each row last tiered up (a rebuild keeps its TIER UP! flash). */
  const tierUpAt = new Map<string, number>();
  function urow(r: Row, where: string): HTMLElement {
    const hand = handTypeForRow(r.def.id)!;
    const bonusBox = h('div', { class: 'fx-urow__bonus fx-popbox' },
      h('small', { class: 'fx-poptag' }, 'BONUSES'),
      r.bonuses.length
        ? h('div', { class: 'fx-urow__chips' }, ...r.bonuses.map((b) =>
          h('span', { class: `fx-urow__chip is-${b.tone}`, title: b.tip }, h('i', {}, b.label), h('b', {}, b.value))))
        : h('div', { class: 'fx-urow__chips' }, h('span', { class: 'fx-urow__chip is-empty' }, 'NONE YET')),
    );
    return h('article', {
      class: `fx-urow${r.tier === 0 ? ' is-fresh' : ''}${r.hits === 0 ? ' is-empty' : ''}`
        + ((tierUpAt.get(r.def.id) ?? 0) > performance.now() - 900 ? ' is-tierup' : ''),
      dataset: { rowId: r.def.id, card: `${where}:${r.def.id}`, where },
      style: { '--acc': `var(${r.def.colorVar})` },
    },
      popWindow(handArt(hand.type, hand.suit), {
        kind: GROUP_LABEL[r.def.group] ?? '',
        badge: `TIER ${r.tier}${r.rebirths ? ` ↻${r.rebirths}` : ''}`,
        note: `${multText(r.mult)} pay`,
      }),
      h('div', { class: 'fx-urow__info fx-popbox' },
        h('div', { class: 'fx-urow__id' },
          h('h3', { class: 'fx-poptag' }, r.def.label.toUpperCase()),
          h('span', { class: 'fx-urow__found' }, ''),
        ),
        h('div', { class: 'fx-urow__tier' },
          h('small', {}, 'TIER'),
          h('b', {}, String(r.tier)),
          h('span', {}, `${multText(r.mult)} pay`),
          r.rebirths ? h('em', { title: `Reborn ${r.rebirths}×` }, `↻${r.rebirths}`) : null,
        ),
        h('div', { class: 'fx-urow__prog' },
          h('div', { class: 'fx-urow__nums' },
            h('b', { class: 'fx-urow__have' }, fmtInt(r.progress)),
            h('span', { class: 'fx-urow__need' }, ` / ${fmtInt(r.target)} hits`),
          ),
          h('span', { class: 'fx-urow__bar' }, h('span', { class: 'fx-urow__fill' })),
          h('span', { class: 'fx-urow__sub' },
            h('em', { class: 'fx-urow__pct' }, ''),
            h('span', { class: 'fx-urow__togo' }, '')),
        ),
      ),
      h('div', { class: 'fx-urow__pays fx-popbox' },
        h('small', { class: 'fx-poptag' }, 'PAYS PER HIT'),
        h('b', {}, r.pays),
        h('span', {}, `Tier ${r.tier + 1}: `, h('em', {}, r.next), h('i', {}, ` (×${r.def.valueGrowth.toFixed(2)})`)),
      ),
      bonusBox,
    );
  }

  const rowEls = (id: string): HTMLElement[] => [...host.querySelectorAll<HTMLElement>(`.fx-urow[data-row-id="${id}"]`)];
  function paintRows(rows: Row[]): void {
    for (const r of rows) for (const el of rowEls(r.def.id)) {
      if (el.closest('[hidden]')) continue;
      const set = (sel: string, text: string): void => {
        const n = el.querySelector<HTMLElement>(sel);
        if (n && n.textContent !== text) n.textContent = text;
      };
      set('.fx-urow__found', r.hits === 0 ? 'None found yet' : `${fmtInt(r.hits)} found`);
      set('.fx-urow__have', fmtInt(r.progress));
      set('.fx-urow__need', ` / ${fmtInt(r.target)} hits`);
      set('.fx-urow__pct', `${Math.floor(r.frac * 100)}%`);
      set('.fx-urow__togo', `${fmtInt(r.target - r.progress)} to tier ${r.tier + 1}`);
      const fill = el.querySelector<HTMLElement>('.fx-urow__fill');
      const w = `${r.frac <= 0 ? 0 : Math.max(1.5, Math.round(r.frac * 1000) / 10)}%`;
      if (fill && fill.style.width !== w) fill.style.width = w;
      el.classList.toggle('is-close', r.frac >= 0.85);
    }
  }

  function paintHead(rows: Row[]): void {
    let close: Row | null = null;
    for (const r of rows) if (r.hits > 0 && (!close || r.frac > close.frac)) close = r;
    setSum(host, 'close', close ? close.def.label : 'Shuffle to start', close?.frac ?? 0, close ? `${Math.floor(close.frac * 100)}%` : '');
    setSum(host, 'tiers', fmtInt(rows.reduce((n, r) => n + r.tier, 0)));
    signs(rows);
  }

  function signs(rows: Row[] | null): void {
    if (!rows) {
      store.setSigns([{ slug: 'ws-secret', name: handUpgradesKnown(state) ? 'LOCKED' : MYSTERY_NAME, label: lockedName(), art: () => windowArt('', MYSTERY_ICON) }]);
      return;
    }
    const tiers = (list: Row[]): string => `${fmtInt(list.reduce((n, r) => n + r.tier, 0))} tiers`;
    store.setSigns([
      { slug: 'ws-all', name: 'ALL', note: tiers(rows), label: 'All hands', art: () => windowArt('shuffle_master', '⚡') },
      ...groups.map((g) => ({
        slug: `ws-${g.id}`, name: SIGN[g.id] ?? g.title.toUpperCase(), label: g.title, note: tiers(rows.filter((r) => r.def.group === g.id)),
        art: () => [handArt(SIGN_ART[g.id] ?? 'One Pair')],
      })),
    ]);
  }

  /** What a row's built markup depends on (numbers are painted live). */
  const rowKey = (r: Row): string => [r.tier, r.rebirths, r.pays, r.next, r.bonuses.map((b) => b.label + b.value).join()].join('|');
  const rowKeys = new Map<string, string>();
  /** Swap any row whose markup is stale. */
  function syncRows(rows: Row[]): void {
    for (const r of rows) {
      const k = rowKey(r);
      if (rowKeys.get(r.def.id) === k) continue;
      for (const el of rowEls(r.def.id)) el.replaceWith(urow(r, el.dataset.where!));
      rowKeys.set(r.def.id, k);
    }
  }

  let paintTimer: number | null = null;
  let lastPaint = 0;
  function schedulePaint(): void {
    if (paintTimer !== null) return;
    paintTimer = window.setTimeout(() => {
      paintTimer = null;
      if (!root.isConnected || !on()) return;
      lastPaint = performance.now();
      const rows = model();
      syncRows(rows);
      paintHead(rows);
      paintRows(rows);
    }, Math.max(0, 250 - (performance.now() - lastPaint)));
  }

  const view = liveRender({
    state, root, host,
    // Built once; after that a tier-up or payout change swaps just that
    // row (rebuilding all 12 rows + board on every tier-up cost a full
    // layout, often several times a second at top auto-shuffle speed).
    key: () => (on() ? 'workshop' : lockedName()),
    render: () => {
      if (!on()) {
        signs(null);
        return [storeSection({
          slug: 'ws-secret', title: lockedName(), open: true, body: lockedBox(),
          about: handUpgradesKnown(state) ? 'Learn the talent and every hand you find levels up.' : 'Nothing to see here yet.',
        })];
      }
      const rows = model();
      signs(rows);
      rowKeys.clear();
      for (const r of rows) rowKeys.set(r.def.id, rowKey(r));
      // Paint numbers right after the rows mount.
      queueMicrotask(() => { paintHead(rows); paintRows(rows); });
      const section = (slug: string, title: string, list: Row[], about: string): HTMLElement => storeSection({
        slug, title, open: store.open() === slug, head: head(), about,
        body: h('div', { class: 'fx-store__rows' }, ...list.map((r) => urow(r, slug))),
      });
      return [
        // Cashing out is a secret until every hand has been found once.
        section('ws-all', 'All hands', rows, 'Every hand found fills its bar, whether or not it scored. A full bar makes that hand pay more.'
          + (state.platinumUnlocked ? ' Cashing out takes most of the tiers; the Card Memory talent keeps more.' : '')),
        ...groups.map((g) => section(`ws-${g.id}`, g.title, rows.filter((r) => r.def.group === g.id), g.blurb)),
      ];
    },
    live: () => schedulePaint(),
  });

  const offTier = state.events.on('handUpgradeTier', (ev) => {
    tierUpAt.set(ev.rowId, performance.now());
    requestAnimationFrame(() => {
      for (const el of rowEls(ev.rowId)) el.classList.add('is-tierup');
    });
  });
  const offCompact = compactCards(root, { card: '.fx-urow', key: 'card' });
  (root as { __cleanup?: () => void }).__cleanup = () => {
    view.off(); offTier(); offCompact(); store.off();
    if (paintTimer !== null) window.clearTimeout(paintTimer);
  };
  return root;
}

/** Compact rail variant — same content, denser layout for the sidebar. */
export function HandUpgradesRail({ state }: Props): HTMLElement {
  const root = h('div', { class: 'rail-upgrades' });

  function render(): void {
    const baseCtx = buildBaseCtx(state);
    replaceChildren(root,
      h('div', { class: 'sidebar__title' }, 'Hand upgrades'),
      h('div', { class: 'rail-upgrades__list' },
        ...HAND_UPGRADE_ROWS.map((def) => upgradeCard(def, state, baseCtx, /* compact */ true)),
      ),
    );
  }

  render();
  const offChange = state.events.on('change', render);
  const offTier = state.events.on('handUpgradeTier', (ev) => {
    const el = root.querySelector(`[data-row-id="${ev.rowId}"]`);
    if (el) {
      el.classList.remove('is-tiered');
      void (el as HTMLElement).offsetWidth;
      el.classList.add('is-tiered');
    }
  });
  (root as any).__cleanup = () => { offChange(); offTier(); };

  return root;
}

function upgradeCard(
  def: HandUpgradeRowDef,
  state: GameState,
  baseCtx: Omit<RowValueContext, 'payoutMult' | 'chipBoosterMult' | 'casinoBonusMult' | 'achievementMult'>,
  compact: boolean,
): HTMLElement {
  const st = ensureRow(state.handUpgrades, def.id);
  const pct = Math.min(100, Math.floor((st.progress / Math.max(1, st.target)) * 100));
  const valueMultDisplay = st.valueMult >= 100
    ? `×${formatShort(st.valueMult)}`
    : `×${st.valueMult.toFixed(2)}`;

  // Resolve the full RowValueContext for this hand-type (pulls chip + casino mults).
  const ctx = ctxForRow(state, baseCtx, def.id);

  // Two displayed values:
  //   • baseValue    — HAND_VALUES × tier mult × angel (no transient boosters)
  //   • boostedValue — what the player actually earns per hit (full chain)
  // If they're equal (no chip/cash/casino boosters in play), the boost row
  // collapses so the card doesn't show redundant info.
  const baseValue = rowBaseValue(def.id, ctx);
  const boostedValue = rowCurrentValue(def.id, ctx);
  const valueDisplay = formatMoney(boostedValue);
  const baseDisplay = formatMoney(baseValue);
  const boostFactor = baseValue > 0 ? boostedValue / baseValue : 1;
  const hasBoost = boostFactor > 1.001;

  const nextBoosted = boostedValue * def.valueGrowth;
  const nextMult = st.valueMult * def.valueGrowth;
  const nextValueDisplay = formatMoney(nextBoosted);

  // Laid out like the Upgrade Table picker cards: strip · icon + title +
  // tier · what it pays now · base / boost / next · progress to next tier.
  const boostFactorDisplay = boostFactor >= 100
    ? `×${formatShort(boostFactor)}`
    : boostFactor >= 10
      ? `×${boostFactor.toFixed(1)}`
      : `×${boostFactor.toFixed(2)}`;
  const stat = (label: string, value: string, sub?: string): HTMLElement =>
    h('p', { class: 'fx-card__stat' }, h('span', {}, label), h('b', {}, value), sub ? h('i', {}, sub) : null);

  return h('article', {
    class: 'fx-card fx-card--upgrade' + (compact ? ' fx-card--compact' : '') + (st.tier > 0 ? ' is-tiered-once' : ''),
    dataset: { rowId: def.id, tier: String(st.tier) },
    style: { '--card-accent': `var(${def.colorVar})` },
    title:
      `Per hit (with boosts): ${valueDisplay}  ·  Base: ${baseDisplay}\n` +
      `Multiplier: ${valueMultDisplay}  ·  Tier ${st.tier}\n` +
      `Next tier (${(def.valueGrowth).toFixed(2)}× boost): ${nextValueDisplay} (×${nextMult.toFixed(2)})`,
  },
    h('span', { class: 'fx-card__swatch', aria: { hidden: 'true' } }),
    h('div', { class: 'fx-card__head' },
      h('span', { class: 'fx-card__icon', aria: { hidden: 'true' } }, def.emblem),
      h('b', { class: 'fx-card__title' }, def.label),
      h('span', { class: 'fx-card__stack' }, `T${st.tier}`),
    ),
    h('p', { class: 'fx-card__desc' }, `Pays ${valueDisplay} per hit · ${valueMultDisplay} multiplier.`),
    compact ? null : stat('BASE', baseDisplay),
    compact || !hasBoost ? null : stat('BOOST', boostFactorDisplay, `+${Math.round((boostFactor - 1) * 100)}%`),
    compact ? null : stat('NEXT TIER', nextValueDisplay, `×${def.valueGrowth.toFixed(2)}`),
    h('div', { class: 'fx-card__bar' },
      h('span', { class: 'fx-card__bar-fill', style: { width: pct + '%' } }),
    ),
    h('p', { class: 'fx-card__bar-text' }, `${formatShort(st.progress)} / ${formatShort(st.target)} hits to tier ${st.tier + 1}`),
  );
}
