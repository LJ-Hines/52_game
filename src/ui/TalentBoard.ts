/**
 * TalentBoard — the Casino Manager's whiteboard: the platinum skill tree.
 *
 * Talents (ANGEL_UPGRADES) are drawn as marker-pen circles joined by lines,
 * from House Edge at the top down through the tiers. Click one to read it on
 * the sticky note, then LEARN it with platinum chips. Talents are kept
 * through every cash-out.
 *
 *   ring + line colours   green = full · blue = open · grey dashes = locked
 *   yellow highlighter    you can afford the next level now
 *
 * ManagePanel rebuilds it when `talentBoardKey()` changes.
 */
import type { GameState } from '../game/state';
import type { Purchases } from '../game/purchase';
import {
  ANGEL_UPGRADES, TALENT_COLS, TALENT_TIERS, angelUpgradeCost, computeAngelEffects, perkLevel, talentOpen,
  type AngelUpgradeDef,
} from '../game/angelPrestige';
import { formatShort } from '../utils/format';
import { h } from '../utils/dom';

type NodeState = 'full' | 'ready' | 'open' | 'locked';

const DEFS = Object.values(ANGEL_UPGRADES);
const ROOT = 'house_edge';
/** Height of a talent's circle centre within its tier (0–1); matches the CSS. */
const RING_Y = 0.36;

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

/** The talent shown on the sticky note (kept while you switch tabs). */
let selected: string = ROOT;

export function selectTalent(id: string): void {
  if (ANGEL_UPGRADES[id]) selected = id;
}

/** Everything on the board that can change, for ManagePanel's rebuild check. */
export function talentBoardKey(state: GameState): unknown {
  return [selected, state.angel.angelsBanked, state.angel.levels];
}

export function TalentBoard({ state, purchases }: { state: GameState; purchases: Purchases }): HTMLElement {
  const levels = state.angel.levels;
  const stateOf = (d: AngelUpgradeDef): NodeState => {
    if (perkLevel(levels, d.id) >= d.maxLevel) return 'full';
    if (!talentOpen(levels, d)) return 'locked';
    return purchases.canBuyAngelUpgrade(d.id).ok ? 'ready' : 'open';
  };

  // ── Marker lines ─────────────────────────────────────────────────────
  // Drawn in "tier" units and stretched to the board, so they follow the
  // circles at any size.
  const lines = DEFS.flatMap((d) => (d.after ?? []).map((a) => {
    const from = ANGEL_UPGRADES[a.id]!;
    const x1 = from.at.col + 0.5, y1 = from.at.tier + RING_Y;
    const x2 = d.at.col + 0.5, y2 = d.at.tier + RING_Y;
    // A little hand wobble, the same every time for a given line.
    const wob = ((d.at.col * 7 + d.at.tier * 5 + from.at.col * 3) % 5 - 2) * 0.03;
    const kind = perkLevel(levels, d.id) > 0 && perkLevel(levels, a.id) > 0 ? 'done'
      : perkLevel(levels, a.id) >= a.level ? 'open' : 'locked';
    return `<path class="is-${kind}" d="M${x1} ${y1} C${x1 + wob} ${y1 + 0.62} ${x2 - wob} ${y2 - 0.66} ${x2} ${y2}"/>`;
  }));
  const ink = h('div', { class: 'fx-wb__ink', aria: { hidden: 'true' } });
  ink.innerHTML = `<svg viewBox="0 0 ${TALENT_COLS} ${TALENT_TIERS}" preserveAspectRatio="none">${lines.join('')}</svg>`;

  // ── Talents ──────────────────────────────────────────────────────────
  const node = (d: AngelUpgradeDef): HTMLElement => {
    const lvl = perkLevel(levels, d.id);
    const st = stateOf(d);
    const status = st === 'full' ? 'fully learned' : st === 'locked' ? 'locked' : st === 'ready' ? 'ready to learn' : 'open';
    return h('button', {
      class: `fx-wb__node is-${st}${lvl > 0 ? ' is-owned' : ''}${d.id === ROOT ? ' is-root' : ''}`, type: 'button',
      style: { '--col': d.at.col, '--tier': d.at.tier },
      dataset: { talent: d.id },
      aria: { pressed: String(d.id === selected), label: `${d.name}, level ${lvl} of ${d.maxLevel}, ${status}` },
    },
      h('span', { class: 'fx-wb__ring' },
        h('i', {}, d.icon ?? '♛'),
        h('em', {}, st === 'full' ? '✓' : `${lvl}/${d.maxLevel}`)),
      h('b', {}, shortName(d)),
    );
  };

  // ── Sticky note: the picked talent ───────────────────────────────────
  const def = ANGEL_UPGRADES[selected] ?? ANGEL_UPGRADES[ROOT]!;
  const lvl = perkLevel(levels, def.id);
  const st = stateOf(def);
  const buy = purchases.canBuyAngelUpgrade(def.id);
  const cost = angelUpgradeCost(def, lvl);
  const fx = effectLines(state, def, lvl);
  const note = h('aside', { class: `fx-wb__note is-${st}`, aria: { live: 'polite' } },
    h('h4', {}, def.name),
    h('small', {}, `Level ${lvl} of ${def.maxLevel}`),
    h('p', {}, def.desc),
    h('dl', {},
      fx.now ? [h('dt', {}, 'Now'), h('dd', {}, fx.now)] : null,
      fx.next ? [h('dt', {}, lvl > 0 ? 'Next' : 'Gives'), h('dd', {}, fx.next)] : null),
    st === 'full' ? h('div', { class: 'fx-wb__say' }, '✓ Fully learned. Yours for good.')
      : st === 'locked' ? h('div', { class: 'fx-wb__say' }, `🔒 ${buy.reason ?? 'Locked'}`)
        : h('button', { class: 'fx-wb__learn', type: 'button', disabled: !buy.ok, dataset: { learn: def.id } },
          `${buy.ok ? 'LEARN ·' : 'NEED'} ${cost} CHIP${cost === 1 ? '' : 'S'}`),
  );

  const banked = state.angel.angelsBanked;
  const got = DEFS.reduce((n, d) => n + Math.min(d.maxLevel, perkLevel(levels, d.id)), 0);
  const all = DEFS.reduce((n, d) => n + d.maxLevel, 0);
  return h('div', { class: 'fx-wb' },
    h('div', { class: 'fx-wb__board' },
      h('div', { class: 'fx-wb__head' },
        h('h3', {}, 'The Master Plan'),
        h('span', { class: 'fx-wb__chips' }, h('b', {}, `♛ ${formatShort(banked)}`), ` ${banked === 1 ? 'chip' : 'chips'} to spend`),
        h('span', { class: 'fx-wb__count' }, `${got}/${all} learned`)),
      h('div', { class: 'fx-wb__body' },
        h('div', { class: 'fx-wb__tree', style: { '--tiers': TALENT_TIERS, '--cols': TALENT_COLS } }, ink, ...DEFS.map(node)),
        note),
    ),
    h('div', { class: 'fx-wb__tray', aria: { hidden: 'true' } },
      h('i', { class: 'is-black' }), h('i', { class: 'is-blue' }), h('i', { class: 'is-green' }), h('i', { class: 'is-red' }), h('i', { class: 'is-eraser' })),
  );
}

/** Talents you can afford right now (for badges). */
export function talentsReady(purchases: Purchases): number {
  return DEFS.filter((d) => purchases.canBuyAngelUpgrade(d.id).ok).length;
}

