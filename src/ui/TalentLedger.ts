/**
 * TalentLedger — an open ledger: the platinum skill tree.
 *
 * Left page: talents (ANGEL_UPGRADES) inked as circles joined by lines, from
 * More Tables and Table Upgrades at the top down through the tiers. Right page: the entry for the
 * talent you picked, where you LEARN it with platinum chips.
 * Talents are kept through every cash-out; RESET
 * TALENTS, under the account, unlearns them all and pays back what they cost.
 *
 *   ring         a casino chip edge, one slice per level, filled as you learn
 *   ring colour  green = full · blue = open · gold = you can afford it now ·
 *                grey dashes = locked
 *   price tag    what the next level costs, on every open talent
 *
 * ManagePanel rebuilds it when `talentLedgerKey()` changes.
 */
import type { GameState } from '../game/state';
import type { Purchases } from '../game/purchase';
import {
  ANGEL_UPGRADES, TALENT_COLS, TALENT_RESET_FEE, TALENT_TIERS, angelUpgradeCost, computeAngelEffects, perkLevel, talentOpen,
  type AngelUpgradeDef,
} from '../game/angelPrestige';
import { introSeen } from '../game/intros';
import { formatShort } from '../utils/format';
import { h } from '../utils/dom';
import { talentArt } from './art/talentArt';

type NodeState = 'full' | 'ready' | 'open' | 'locked';

const DEFS = Object.values(ANGEL_UPGRADES);
const ROOT = 'more_tables';
/** Height of a talent's circle centre within its tier (0–1); matches the CSS. */
const RING_Y = 0.34;

const pctText = (x: number): string => `${Math.round(x * 1000) / 10}%`;
/** "Automation: Tip Runs" is just "Tip Runs" under its circle. */
const shortName = (d: AngelUpgradeDef): string => d.name.replace(/^Automation: /, '');

/** What the talent gives now, and what the next level would give. */
function effectLines(state: GameState, def: AngelUpgradeDef, lvl: number): { now: string | null; next: string | null } {
  let at: (l: number) => string;
  if (def.describe) at = def.describe;
  else if (def.incomeMultPerLevel) at = (l) => `+${pctText(def.incomeMultPerLevel! * l)} cash`;
  else if (def.autoIntervalCutPerLevel) at = (l) => `−${pctText(1 - Math.pow(1 - def.autoIntervalCutPerLevel!, l))} auto-shuffle wait`;
  else {
    const cap = computeAngelEffects(state.angel.levels, state.angel.angelsLifetime).comboCap;
    at = (l) => `Shuffle-chain cap ×${(cap + (def.comboCapBonusPerLevel ?? 0) * (l - lvl)).toFixed(0)}`;
  }
  return { now: lvl > 0 ? at(lvl) : null, next: lvl < def.maxLevel ? at(lvl + 1) : null };
}

/** The talent on the right page (kept while you switch tabs). The first look
 *  opens on one you can afford. */
let selected: string | null = null;

/** Small screens: the entry slip is open, showing the full description. */
let expanded = false;
export function toggleTalentEntry(): void { expanded = !expanded; }

export function selectTalent(id: string): void {
  if (ANGEL_UPGRADES[id]) selected = id;
}

/** Everything in the ledger that can change, for ManagePanel's rebuild check. */
export function talentLedgerKey(state: GameState): unknown {
  return [selected, expanded, state.angel.angelsBanked, state.angel.levels, state.staffMet, introSeen(state, 'talent_reset')];
}

/** Where the tree was scrolled to: the book is drawn again at every change. */
let treeTop: number | null = null;
/** Put a fresh book back where it was; the first look goes to the picked talent. */
export function holdTreeScroll(book: HTMLElement): void {
  const box = book.querySelector<HTMLElement>('.fx-tl__scroll');
  if (!box) return;
  const pick = box.querySelector<HTMLElement>('[aria-pressed="true"]');
  box.scrollTop = treeTop ?? (pick ? pick.offsetTop - (box.clientHeight - pick.offsetHeight) / 2 : 0);
  box.addEventListener('scroll', () => { treeTop = box.scrollTop; }, { passive: true });
}

const learned = (state: GameState): { got: number; all: number } => ({
  got: DEFS.reduce((n, d) => n + Math.min(d.maxLevel, perkLevel(state.angel.levels, d.id)), 0),
  all: DEFS.reduce((n, d) => n + d.maxLevel, 0),
});
/** "15/70", for the ledger's sign. */
export function talentLevels(state: GameState): string {
  const { got, all } = learned(state);
  return `${got}/${all}`;
}

/** Talents that open when `def` reaches a level it doesn't have yet. */
function opensNext(levels: Record<string, number>, def: AngelUpgradeDef): string | null {
  const lvl = perkLevel(levels, def.id);
  const waiting = DEFS.flatMap((d) => (d.after ?? [])
    .filter((a) => a.id === def.id && a.level > lvl && !talentOpen(levels, d))
    .map((a) => ({ level: a.level, name: shortName(d) })));
  if (!waiting.length) return null;
  const at = Math.min(...waiting.map((w) => w.level));
  const names = waiting.filter((w) => w.level === at).map((w) => w.name).join(', ');
  return def.maxLevel > 1 ? `Level ${at}: ${names}` : names;
}

const chipIcon = (): HTMLElement => h('span', { class: 'fx-tl__chip', aria: { hidden: 'true' } }, '♛');

/** A talent's picture in its ring. */
function ring(d: AngelUpgradeDef, lvl: number): HTMLElement {
  return h('span', { class: 'fx-tl__ring', style: { '--max': d.maxLevel, '--lvl': Math.min(lvl, d.maxLevel) } },
    h('span', { class: 'fx-tl__face' }, talentArt(d.id) ?? h('i', {}, d.icon ?? '♛')));
}

export function TalentLedger({ state, purchases }: { state: GameState; purchases: Purchases }): HTMLElement {
  const levels = state.angel.levels;
  selected ??= DEFS.filter((d) => purchases.canBuyAngelUpgrade(d.id).ok)
    .sort((a, b) => a.at.tier - b.at.tier || a.at.col - b.at.col)[0]?.id ?? ROOT;
  const stateOf = (d: AngelUpgradeDef): NodeState => {
    if (perkLevel(levels, d.id) >= d.maxLevel) return 'full';
    const c = purchases.canBuyAngelUpgrade(d.id);
    return c.locked ? 'locked' : c.ok ? 'ready' : 'open';
  };

  // ── Inked lines ─────────────────────────────────────────────────────
  // Drawn in "tier" units and stretched to the page, so they follow the
  // circles at any size.
  const lines = DEFS.flatMap((d) => (d.after ?? []).map((a) => {
    const from = ANGEL_UPGRADES[a.id]!;
    const x1 = from.at.col + 0.5, y1 = from.at.tier + RING_Y;
    const x2 = d.at.col + 0.5, y2 = d.at.tier + RING_Y;
    const kind = perkLevel(levels, d.id) > 0 && perkLevel(levels, a.id) > 0 ? 'done'
      : perkLevel(levels, a.id) >= a.level ? 'open' : 'locked';
    // To the next tier, lines turn in the gap under the names; longer ones sweep across.
    const bend = y2 - y1 > 1
      ? `V${y1 + 0.3} C${x1} ${y1 + 0.74} ${x2} ${y2 - 0.7} ${x2} ${y2 - 0.26}`
      : `V${y1 + 0.52} C${x1} ${y1 + 0.68} ${x2} ${y1 + 0.58} ${x2} ${y1 + 0.76}`;
    return `<path class="is-${kind}" d="M${x1} ${y1} ${bend} V${y2}"/>`;
  }));
  const ink = h('div', { class: 'fx-tl__ink', aria: { hidden: 'true' } });
  ink.innerHTML = `<svg viewBox="0 0 ${TALENT_COLS} ${TALENT_TIERS}" preserveAspectRatio="none">${lines.join('')}</svg>`;

  // ── Talents ──────────────────────────────────────────────────────────
  const node = (d: AngelUpgradeDef): HTMLElement => {
    const lvl = perkLevel(levels, d.id);
    const st = stateOf(d);
    const status = st === 'full' ? 'fully learned' : st === 'locked' ? 'locked' : st === 'ready' ? 'ready to learn' : 'open';
    return h('button', {
      class: `fx-tl__node is-${st}${lvl > 0 ? ' is-owned' : ''}${d.id === ROOT ? ' is-root' : ''}`, type: 'button',
      style: { '--col': d.at.col, '--tier': d.at.tier },
      dataset: { talent: d.id },
      aria: { pressed: String(d.id === selected), label: `${d.name}, level ${lvl} of ${d.maxLevel}, ${status}` },
    },
      h('span', { class: 'fx-tl__pic' },
        ring(d, lvl),
        st === 'full' ? h('em', {}, '✓') : st === 'locked' ? null : h('em', {}, `${lvl}/${d.maxLevel}`),
        st === 'open' || st === 'ready' ? h('small', {}, `♛${angelUpgradeCost(d, lvl)}`) : null),
      h('b', {}, shortName(d)),
    );
  };

  // ── Right page: the picked talent's entry ────────────────────────────
  const def = ANGEL_UPGRADES[selected]!;
  const lvl = perkLevel(levels, def.id);
  const st = stateOf(def);
  const buy = purchases.canBuyAngelUpgrade(def.id);
  const cost = angelUpgradeCost(def, lvl);
  const fx = effectLines(state, def, lvl);
  const opens = opensNext(levels, def);
  const price = `${cost} CHIP${cost === 1 ? '' : 'S'}`;
  const learn = buy.wait ? buy.reason!.toUpperCase() : `${buy.ok ? 'LEARN ·' : 'NEED'} ${price}`;
  // Small screens: a one-line summary (name, what it gives, LEARN) with an
  // arrow that opens the rest. Hidden on wide screens, where it all shows.
  const bar = h('div', { class: 'fx-tl__bar' },
    h('button', {
      class: 'fx-tl__more', type: 'button', dataset: { talentMore: '1' },
      aria: { expanded: String(expanded), label: `${def.name}: ${expanded ? 'hide' : 'show'} details` },
    },
      ring(def, lvl),
      h('span', {},
        h('b', {}, shortName(def), h('small', {}, `${lvl}/${def.maxLevel}`), h('i', { aria: { hidden: 'true' } }, expanded ? '▼' : '▲')),
        h('em', {}, st === 'locked' ? `🔒 ${buy.reason ?? 'Locked'}` : fx.next ?? fx.now ?? ''))),
    st === 'full' ? h('div', { class: 'fx-tl__done' }, '✓ LEARNED')
      : st === 'locked' ? null
        : h('button', { class: 'fx-tl__learn', type: 'button', disabled: !buy.ok, dataset: { learn: def.id } },
          ...(buy.wait ? ['AFTER', `CASH-OUT ${def.cashOuts![lvl]}`] : [buy.ok ? 'LEARN' : 'NEED', price]).map((x) => h('span', {}, x))),
  );
  const entry = h('div', { class: `fx-tl__entry is-${st}${expanded ? ' is-expanded' : ''}`, aria: { live: 'polite' } },
    bar,
    h('div', { class: 'fx-tl__head' },
      ring(def, lvl),
      h('div', {}, h('h4', {}, def.name), h('span', {}, st === 'full' ? 'Fully learned' : `Level ${lvl} of ${def.maxLevel}`))),
    h('p', {}, def.desc),
    h('dl', { class: 'fx-tl__fx' },
      ...([['Now', fx.now, 'now'], [lvl > 0 ? 'Next' : 'Gives', fx.next, 'next'], ['Opens', opens, 'opens']] as const)
        .filter(([, v]) => v)
        .map(([k, v, c]) => h('div', { class: `is-${c}` }, h('dt', {}, k), h('dd', {}, v!)))),
    st === 'full' ? h('div', { class: 'fx-tl__stamp' }, 'PAID IN FULL')
      : st === 'locked' ? h('div', { class: 'fx-tl__say' }, `🔒 ${buy.reason ?? 'Locked'}`)
        : h('button', { class: 'fx-tl__learn', type: 'button', disabled: !buy.ok, dataset: { learn: def.id } },
          learn),
  );

  const reset = purchases.canResetTalents();
  const { got, all } = learned(state);
  return h('div', { class: 'fx-tl' },
    // On the desk around the book.
    h('div', { class: 'fx-tl__lamp', aria: { hidden: 'true' } }),
    h('div', { class: 'fx-tl__pen', aria: { hidden: 'true' } }),
    h('div', { class: 'fx-tl__chips', aria: { hidden: 'true' } }, h('i', {}), h('i', {}), h('i', {})),
    h('div', { class: 'fx-tl__book' },
      h('div', { class: 'fx-tl__page is-left' },
        h('h3', { class: 'fx-tl__title' }, 'TALENTS'),
        h('div', { class: 'fx-tl__scroll' },
          h('div', { class: 'fx-tl__tree', style: { '--tiers': TALENT_TIERS, '--cols': TALENT_COLS } }, ink, ...DEFS.map(node)))),
      h('div', { class: 'fx-tl__page is-right' },
        h('div', { class: 'fx-tl__account' },
          h('h3', { class: 'fx-tl__title' }, 'PLATINUM ACCOUNT'),
          h('div', { class: 'fx-tl__funds' }, chipIcon(), h('b', {}, formatShort(state.angel.angelsBanked)), h('span', {}, 'to spend')),
          h('div', { class: 'fx-tl__got' },
            h('span', {}, 'Levels learned'), h('b', {}, `${got} of ${all}`),
            h('i', { aria: { hidden: 'true' } }, h('u', { style: { width: `${(got / all) * 100}%` } }))),
          reset.ok || introSeen(state, 'talent_reset')
            ? h('button', {
              class: 'fx-tl__reset', type: 'button', disabled: !reset.ok, dataset: { talentReset: '1' },
              title: reset.reason ?? `Unlearn every talent and get back the ${reset.refund} platinum you paid`,
            }, 'RESET', h('span', {}, ' TALENTS'), ` · ${TALENT_RESET_FEE} CHIP${TALENT_RESET_FEE === 1 ? '' : 'S'}`)
            : null),
        entry),
    ),
  );
}

/** Talents you can afford right now (for badges). */
export function talentsReady(purchases: Purchases): number {
  return DEFS.filter((d) => purchases.canBuyAngelUpgrade(d.id).ok).length;
}

