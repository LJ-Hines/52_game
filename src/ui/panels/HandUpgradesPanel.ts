/**
 * HandUpgradesPanel — "The Workshop": every Hand Upgrade row on shelves
 * grouped by rarity (Rare / Flush / Standard), under a storefront header
 * with total tiers, the top multiplier and row rebirths. Progress meters
 * fill in place; cards rebuild only when a tier or payout changes.
 *
 * The same module exports a compact `HandUpgradesRail` used in the
 * Game-tab sidebar — that one is intentionally NOT sectioned (saves
 * vertical space; the rail is for quick reference).
 */
import { GameState } from '../../game/state';
import { MYSTERY_ICON, MYSTERY_NAME, handUpgradesKnown, staffHint } from '../../game/mysteries';
import { handUpgradesOn, staffTablesNeeded } from '../../game/visitors';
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
import { computeAngelEffects } from '../../game/angelPrestige';
import { chipBoosterMult } from '../../game/chipShop';
import { charmMult } from '../../game/tables';
import { achievementHandMults, achievementPayoutMult, pairMasterDollars } from '../../game/achievementBonuses';
import { setHandMults } from '../../game/sets';
import { h, replaceChildren } from '../../utils/dom';
import { PaneFront, shelf, liveRender, compactCards, popWindow } from '../paneKit';
import { phonePager } from '../phonePager';
import { tagBox } from '../tagBox';
import { handArt } from '../art/cardArt';
import { formatMoney, formatShort } from '../../utils/format';

/**
 * Build a value-computation context from the current GameState snapshot.
 *
 * The chip-booster and casino multipliers are inlined here per-row when
 * we call `rowCurrentValue`, so the context returned needs a way to
 * resolve them per hand type — but RowValueContext only carries a single
 * number for each. We pre-resolve them per row at the call site instead;
 * this base context carries the rest of the (per-row-invariant) state.
 */
function buildBaseCtx(state: GameState): Omit<RowValueContext, 'chipBoosterMult' | 'casinoBonusMult' | 'achievementMult'> {
  const angel = computeAngelEffects(state.angel.levels, state.angel.angelsLifetime);
  const pairMasterBonus = pairMasterDollars(state.achievementTiers['pair_master'] ?? 0);
  const flushBonusBySuit = {
    Spades:   state.flushMaster.Spades.completed   ? 100 : 0,
    Hearts:   state.flushMaster.Hearts.completed   ? 100 : 0,
    Diamonds: state.flushMaster.Diamonds.completed ? 100 : 0,
    Clubs:    state.flushMaster.Clubs.completed    ? 100 : 0,
  };
  return {
    // Resting tiers don't pay, so what a hand pays is worked out without them.
    bag: handUpgradesOn(state) ? state.handUpgrades : {},
    flushBonusBySuit,
    // ×2 upgrades are per table now: show the selected table's.
    flushDoubler: state.activeTable.doubler === 'Flush',
    straightDoubler: state.activeTable.doubler === 'Straight',
    pairMasterBonus,
    angelIncomeMult: angel.incomeMult,
  };
}

/** Resolve the full RowValueContext for a specific row id. The chip and
 *  casino multipliers depend on this row's hand type, so we lazily fetch
 *  them per-row here rather than precomputing all 9 hand types up-front. */
function ctxForRow(
  state: GameState,
  base: Omit<RowValueContext, 'chipBoosterMult' | 'casinoBonusMult' | 'achievementMult'>,
  rowId: string,
): RowValueContext {
  const meta = handTypeForRow(rowId);
  if (!meta) {
    return { ...base, chipBoosterMult: 1, casinoBonusMult: 1, achievementMult: 1 };
  }
  const casinoOwnerTier = state.achievementTiers['casino_owner'] ?? 0;
  return {
    ...base,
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
  if (meta?.type === 'Flush' && ctx.flushDoubler) out.push({ label: 'SHOP UPGRADE', value: '×2', tip: 'Flush ×2 from the Shop', tone: 'mint' });
  if (meta?.type === 'Straight' && ctx.straightDoubler) out.push({ label: 'SHOP UPGRADE', value: '×2', tip: 'Straight ×2 from the Shop', tone: 'mint' });
  if (meta?.type === 'One Pair' && ctx.pairMasterBonus > 0) {
    out.push({ label: 'PAIR MASTER', value: `+$${ctx.pairMasterBonus}`, tip: 'Pair Master achievement', tone: 'gold' });
  }
  if (ctx.achievementMult > 1.0001) {
    out.push({ label: 'ACHIEVEMENTS', value: multText(ctx.achievementMult), tip: 'Payout bonuses from the Achievements tab', tone: 'gold' });
  }
  if (ctx.chipBoosterMult > 1.0001) out.push({ label: 'CHIP BOOSTER', value: multText(ctx.chipBoosterMult), tip: 'Chip shop booster', tone: 'blue' });
  if (ctx.casinoBonusMult > 1.0001) {
    out.push({ label: `TABLE ${state.activeTableId} TYPE`, value: multText(ctx.casinoBonusMult), tip: 'What the table you last sat at has been upgraded to', tone: 'red' });
  }
  return out;
}

/**
 * HandUpgradesPanel — "The Workshop", laid out like the Hands tab:
 *   Workshop Progress  total tiers, the row closest to its next tier, the
 *                      best payer, and one tier badge per hand row.
 *   Upgrade ladders    one row per hand (grouped Rare / Flush / Common):
 *                      hands found, tier plaque, bar to the next tier,
 *                      what it pays now and next, and any bonuses on it.
 * Bars and counts update in place; a row rebuilds on a tier-up or a
 * payout change and flashes TIER UP!.
 */
export function HandUpgradesPanel({ state }: Props): HTMLElement {
  const known = (): boolean => handUpgradesKnown(state);
  const front = PaneFront({
    theme: 'workshop',
    title: 'THE WORKSHOP',
    sub: !known() ? 'Nothing to see here yet.' : 'Every hand found in a shuffle counts toward its upgrade, whether or not it scored. Fill the bar to tier up and that hand pays more. Common hands tier up often in small steps, rare hands less often in big ones, and they all climb together.'
      // Cashing out is a secret until every hand has been found once.
      + (state.platinumUnlocked ? ' Cashing out takes most of the tiers, and the rest wait for the next Pit Boss; the Card Memory talent keeps more.' : ''),
    purses: [
      { label: 'TOTAL TIERS', icon: '▲', tone: 'blue' },
      { label: 'TOP MULTIPLIER', icon: '×', tone: 'gold' },
      { label: 'HANDS COUNTED', icon: '♣', tone: 'mint' },
    ],
  });
  // The counters would give the secret away.
  if (!known()) front.el.querySelector('.fx-front__purses')?.remove();
  const host = h('div', { class: 'fx-pane__host' });
  const root = h('div', { class: 'view fx-pane view--upgrades' }, front.el, host);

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

  // ── Workshop Progress board ─────────────────────────────────────────
  function board(): HTMLElement {
    return h('div', { class: 'fx-uprog' },
      h('div', { class: 'fx-uprog__count' },
        h('small', {}, 'TOTAL TIERS'),
        h('b', { class: 'fx-uprog__tiers' }, '0'),
        h('span', { class: 'fx-uprog__of' }, `across ${HAND_UPGRADE_ROWS.length} hand upgrades`),
      ),
      h('div', { class: 'fx-uprog__mid' },
        h('div', { class: 'fx-uprog__next' },
          h('small', {}, 'CLOSEST TIER-UP'),
          h('b', { class: 'fx-uprog__close' }, '—'),
        ),
        h('span', { class: 'fx-uprog__bar' }, h('span', { class: 'fx-uprog__fill' })),
        h('span', { class: 'fx-uprog__togo' }, ''),
        h('div', { class: 'fx-uprog__best' }, h('small', {}, 'TOP PAYER'), h('span', { class: 'fx-uprog__bestv' }, '—')),
      ),
      h('div', { class: 'fx-uprog__sets' },
        h('small', {}, 'TIERS BY HAND'),
        h('div', { class: 'fx-uprog__badges' },
          ...HAND_UPGRADE_ROWS.map((def) => h('span', {
            class: 'fx-uprog__badge', dataset: { row: def.id }, style: { '--acc': `var(${def.colorVar})` }, title: def.label,
          }, h('i', {}, def.emblem), h('b', {}, '0'))),
        ),
      ),
    );
  }

  function lockedBox(): HTMLElement {
    return h('div', { class: 'fx-lucky__locked' },
      h('span', { class: 'fx-lucky__what', aria: { hidden: 'true' } }, MYSTERY_ICON),
      h('div', {}, h('b', {}, MYSTERY_NAME), h('span', {}, `🔒 ${staffHint(state, 'pit')}`)));
  }
  /** Between a cash-out and the next Pit Boss. */
  function restingBox(): HTMLElement | null {
    return handUpgradesOn(state) ? null : tagBox('RESTING', 'red', h('p', {},
      `The Pit Boss runs Hand Upgrades. Hire him at ${staffTablesNeeded(state, 'pit')} tables and the tiers you kept pay again, and new hands count.`));
  }

  // ── Upgrade rows ────────────────────────────────────────────────────
  /** When each row last tiered up (a rebuild keeps its TIER UP! flash). */
  const tierUpAt = new Map<string, number>();
  function urow(r: Row): HTMLElement {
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
      dataset: { rowId: r.def.id },
      style: { '--acc': `var(${r.def.colorVar})` },
    },
      h('div', { class: 'fx-urow__info fx-popbox' },
        h('div', { class: 'fx-urow__id' },
          h('span', { class: 'fx-urow__emblem', aria: { hidden: 'true' } }, r.def.emblem),
          h('div', {},
            h('small', {}, GROUP_LABEL[r.def.group] ?? ''),
            h('h3', { class: 'fx-poptag' }, r.def.label.toUpperCase()),
            h('span', { class: 'fx-urow__found' }, ''),
          ),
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
        h('span', {}, `Tier ${r.tier + 1}: `, h('em', {}, r.next), ` (×${r.def.valueGrowth.toFixed(2)})`),
      ),
      bonusBox,
    );
  }

  function paintRows(rows: Row[]): void {
    for (const r of rows) {
      const el = host.querySelector<HTMLElement>(`.fx-urow[data-row-id="${r.def.id}"]`);
      if (!el) continue;
      const set = (sel: string, text: string): void => {
        const n = el.querySelector<HTMLElement>(sel);
        if (n && n.textContent !== text) n.textContent = text;
      };
      set('.fx-urow__found', r.hits === 0 ? 'None found yet' : `${fmtInt(r.hits)} found`);
      set('.fx-urow__have', fmtInt(r.progress));
      set('.fx-urow__need', ` / ${fmtInt(r.target)} hits`);
      set('.fx-urow__pct', `${Math.floor(r.frac * 100)}%`);
      set('.fx-urow__togo', `${fmtInt(r.target - r.progress)} to tier ${r.tier + 1}`);
      const fill = el.querySelector<HTMLElement>('.fx-urow__fill');
      const w = `${r.frac <= 0 ? 0 : Math.max(1.5, Math.round(r.frac * 1000) / 10)}%`;
      if (fill && fill.style.width !== w) fill.style.width = w;
      el.classList.toggle('is-close', r.frac >= 0.85);
    }
  }

  function paintBoard(rows: Row[]): void {
    let tiers = 0, hits = 0, top = rows[0]!, best = rows[0]!, close: Row | null = null;
    for (const r of rows) {
      tiers += r.tier; hits += r.hits;
      if (r.mult > top.mult) top = r;
      if (r.paysN > best.paysN) best = r;
      if (r.hits > 0 && (!close || r.frac > close.frac)) close = r;
    }
    front.setPurse(0, fmtInt(tiers));
    front.setPurse(1, multText(top.mult), `Best row: ${top.def.label}`);
    front.setPurse(2, formatShort(hits), `${fmtInt(hits)} hands counted toward upgrades`);
    const b = host.querySelector<HTMLElement>('.fx-uprog');
    if (!b) return;
    const set = (sel: string, text: string): void => {
      const n = b.querySelector<HTMLElement>(sel);
      if (n && n.textContent !== text) n.textContent = text;
    };
    set('.fx-uprog__tiers', fmtInt(tiers));
    set('.fx-uprog__close', close ? `${close.def.emblem} ${close.def.label.toUpperCase()} → TIER ${close.tier + 1}` : 'SHUFFLE TO START');
    set('.fx-uprog__togo', close ? `${fmtInt(close.progress)} / ${fmtInt(close.target)} hits · ${fmtInt(close.target - close.progress)} to go` : 'Every hand found counts.');
    set('.fx-uprog__bestv', `${best.def.label} · ${best.pays} per hit`);
    const fill = b.querySelector<HTMLElement>('.fx-uprog__fill');
    if (fill) {
      fill.style.width = `${close ? Math.max(1, Math.round(close.frac * 1000) / 10) : 0}%`;
      if (close) fill.style.setProperty('--acc', `var(${close.def.colorVar})`);
    }
    const maxTier = Math.max(1, ...rows.map((r) => r.tier));
    for (const r of rows) {
      const badge = b.querySelector<HTMLElement>(`.fx-uprog__badge[data-row="${r.def.id}"]`);
      if (!badge) continue;
      const t = String(r.tier);
      const bt = badge.querySelector('b');
      if (bt && bt.textContent !== t) bt.textContent = t;
      badge.classList.toggle('is-on', r.tier > 0);
      badge.classList.toggle('is-top', r.tier > 0 && r.tier === maxTier);
      badge.style.setProperty('--glow', String(Math.min(1, r.tier / maxTier)));
      const tip = `${r.def.label}: tier ${r.tier} · ${fmtInt(r.progress)} / ${fmtInt(r.target)} to next`;
      if (badge.title !== tip) badge.title = tip;
    }
  }

  /** What a row's built markup depends on (numbers are painted live). */
  const rowKey = (r: Row): string => [r.tier, r.rebirths, r.pays, r.next, r.bonuses.map((b) => b.label + b.value).join()].join('|');
  const rowKeys = new Map<string, string>();
  /** Swap any row whose markup is stale, and refresh the shelf tier badges. */
  function syncRows(rows: Row[]): void {
    let changed = false;
    for (const r of rows) {
      const k = rowKey(r);
      if (rowKeys.get(r.def.id) === k) continue;
      const el = host.querySelector<HTMLElement>(`.fx-urow[data-row-id="${r.def.id}"]`);
      if (!el) continue;
      el.replaceWith(urow(r));
      rowKeys.set(r.def.id, k);
      changed = true;
    }
    if (!changed) return;
    for (const grp of HAND_UPGRADE_GROUPS) {
      const badge = host.querySelector<HTMLElement>(`.fx-shelf--ws-${grp.id} .fx-shelf__count`);
      const t = `${rows.filter((r) => r.def.group === grp.id).reduce((n, r) => n + r.tier, 0)} TIERS`;
      if (badge && badge.textContent !== t) badge.textContent = t;
    }
  }

  let paintTimer: number | null = null;
  let lastPaint = 0;
  function schedulePaint(): void {
    if (paintTimer !== null) return;
    paintTimer = window.setTimeout(() => {
      paintTimer = null;
      if (!root.isConnected || !known()) return;
      lastPaint = performance.now();
      const rows = model();
      syncRows(rows);
      paintBoard(rows);
      paintRows(rows);
    }, Math.max(0, 250 - (performance.now() - lastPaint)));
  }

  const view = liveRender({
    state, root, host,
    // Built once; after that a tier-up or payout change swaps just that
    // row (rebuilding all 12 rows + board on every tier-up cost a full
    // layout, often several times a second at top auto-shuffle speed).
    key: () => (!known() ? 'secret' : handUpgradesOn(state) ? 'workshop' : 'resting'),
    render: () => {
      if (!known()) return [shelf({ slug: 'ws-secret', title: MYSTERY_NAME, body: lockedBox(), layout: 'free' })];
      const rows = model();
      const out: HTMLElement[] = [shelf({
        slug: 'ws-progress', title: 'Workshop Progress',
        blurb: 'Every hand found fills its upgrade bar. Tier up to make that hand pay more.',
        body: [restingBox(), board()].filter((el) => el !== null), layout: 'free',
      })];
      for (const grp of HAND_UPGRADE_GROUPS) {
        const list = rows.filter((r) => r.def.group === grp.id);
        if (!list.length) continue;
        const tiers = list.reduce((n, r) => n + r.tier, 0);
        out.push(shelf({
          slug: `ws-${grp.id}`, page: 'ws-rows', title: grp.title, blurb: grp.blurb,
          badge: `${tiers} TIERS`,
          body: h('div', { class: 'fx-urows' }, ...list.map(urow)),
          layout: 'free',
        }));
      }
      rowKeys.clear();
      for (const r of rows) rowKeys.set(r.def.id, rowKey(r));
      // Paint numbers right after the rows mount.
      queueMicrotask(() => { paintBoard(rows); paintRows(rows); });
      return out;
    },
    live: () => schedulePaint(),
  });

  const offTier = state.events.on('handUpgradeTier', (ev) => {
    tierUpAt.set(ev.rowId, performance.now());
    requestAnimationFrame(() => {
      const el = host.querySelector<HTMLElement>(`.fx-urow[data-row-id="${ev.rowId}"]`);
      if (!el) return;
      if (el.classList.contains('is-tierup')) return;
      el.classList.add('is-tierup');
    });
  });
  const offCompact = compactCards(root, {
    card: '.fx-urow', key: 'rowId',
    window: (card) => {
      const hand = handTypeForRow(card.dataset.rowId!)!;
      const text = (sel: string): string => card.querySelector(sel)?.textContent ?? '';
      return popWindow(handArt(hand.type, hand.suit), {
        kind: text('.fx-urow__id small'),
        badge: `TIER ${text('.fx-urow__tier b')}${text('.fx-urow__tier em')}`,
        note: text('.fx-urow__tier span'),
      });
    },
  });
  const pager = phonePager(root, {
    id: 'upgrades',
    shelves: {
      'ws-rows': ['⚡', 'UPGRADES'],
      'ws-progress': ['▲', 'PROGRESS'],
      'ws-secret': [MYSTERY_ICON, MYSTERY_NAME],
    },
    first: 'ws-rows',
  });
  (root as { __cleanup?: () => void }).__cleanup = () => {
    view.off(); offTier(); offCompact(); pager.off();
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
  baseCtx: Omit<RowValueContext, 'chipBoosterMult' | 'casinoBonusMult' | 'achievementMult'>,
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
