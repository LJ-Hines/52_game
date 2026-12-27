/**
 * CasinoBonusPicker — what a full table becomes when it's upgraded.
 *
 * Every table type (casinos.ts) is a small tile on its own felt: nine poker
 * hands, then the four suits. Tapping one shows what it does; the button at
 * the bottom pays for the upgrade. "NOT YET", Esc or clicking the backdrop
 * closes it.
 *
 * (File keeps its Casino-era name so existing imports stay unchanged.)
 */
import type { Purchases } from '../game/purchase';
import { payoutMult, payoutText, type GameState } from '../game/state';
import {
  CASINO_BONUSES, HAND_TYPE_IDS, SUIT_TYPE_IDS, tableTypeName, tableTypeText, timesText, type CasinoBonusType,
} from '../game/casinos';
import { BOOST_LOOK, boostShare } from '../game/boosts';
import { h } from '../utils/dom';
import { tagBox } from './tagBox';
import { typeEmblem } from './typeEmblem';
import { tableLevelMult } from '../game/tables';
import { formatMoney } from '../utils/format';

interface Deps {
  state: GameState;
  purchases: Purchases;
  /** Called after the player upgrades (or cancels). */
  onClose?: () => void;
}

export function CasinoBonusPicker({ state, purchases, onClose }: Deps): HTMLElement {
  const table = state.activeTable;
  const cost = purchases.canUpgradeTable().cost;
  const owned = (id: CasinoBonusType): number => table.charms.filter((c) => c === id).length;
  let picked: CasinoBonusType | null = null;

  const backdrop = h('div', { class: 'fx-modal fx-types' });
  const previousFocus = document.activeElement as HTMLElement | null;

  function close(): void {
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    previousFocus?.focus?.();
    onClose?.();
  }

  const tile = (id: CasinoBonusType): HTMLElement => {
    const d = CASINO_BONUSES[id];
    const n = owned(id);
    return h('button', {
      class: 'fx-type', type: 'button', dataset: { type: id },
      style: { '--felt': d.felt[1], '--felt-hi': d.felt[0], '--felt-lo': d.felt[2] },
      aria: { pressed: 'false', label: `${tableTypeName(id)}: ${tableTypeText(id)}` },
      onClick: () => pick(id),
    },
      typeEmblem(id),
      h('b', {}, BOOST_LOOK[d.target].plural.replace(/^(Three|Four) of a Kinds$/, (_, n) => `${n === 'Three' ? 3 : 4} of a Kind`)),
      h('em', {}, timesText(1 + d.value)),
      n ? h('small', {}, n > 1 ? `HAVE ${n}` : 'HAVE') : null);
  };
  const tiles = [...HAND_TYPE_IDS, ...SUIT_TYPE_IDS].map(tile);

  const say = h('div', { class: 'fx-types__say', aria: { live: 'polite' } });
  const go = h('button', { class: 'fx-types__go', type: 'button', disabled: true, onClick: () => {
    if (picked && purchases.upgradeTable(picked)) close();
  } });

  function pick(id: CasinoBonusType | null): void {
    picked = id;
    for (const t of tiles) t.setAttribute('aria-pressed', String(t.dataset.type === id));
    if (!id) {
      say.replaceChildren(h('b', {}, 'Pick what this table is good at'), h('span', {}, 'Rare hands pay the most, but you wait for them.'));
      go.textContent = 'PICK A TYPE';
      return;
    }
    const d = CASINO_BONUSES[id];
    const n = owned(id);
    // Types add up; the table's payout upgrade multiplies on top.
    const boosted = table.doubler && boostShare(d.target, table.doubler, []) === 1;
    say.replaceChildren(
      h('b', {}, `${tableTypeText(id, n + 1)} on this table`),
      h('span', {}, `${d.often}.`
        + (n ? ` Up from ${timesText(1 + d.value * n)}.` : '')
        + (boosted ? ` Multiplies with its ${payoutText(table)} payout: ${timesText((1 + d.value * (n + 1)) * payoutMult(table, table.doubler!))} in all.` : '')));
    go.textContent = `UPGRADE · ${formatMoney(cost)}`;
    (go as HTMLButtonElement).disabled = false;
  }

  const lv = table.charms.length;
  const titleId = `fx-upgrade-title-${table.id}`;
  const card = h('div', {
    class: 'fx-modal__card',
    role: 'dialog',
    aria: { modal: 'true', labelledby: titleId },
  },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '★'),
      h('h2', { id: titleId }, `UPGRADE TABLE ${table.id} → LV${lv + 2}`),
    ),
    h('p', {},
      `Everything here earns ×${tableLevelMult(lv + 1).toFixed(1)} (now ×${tableLevelMult(lv).toFixed(1)}), and the type you pick pays extra. Back to 1 deck; the rest stays.`),
    tagBox('POKER HANDS', 'brass', h('div', { class: 'fx-types__grid' }, ...tiles.slice(0, HAND_TYPE_IDS.length))),
    tagBox('SUITS', 'mint', h('div', { class: 'fx-types__grid is-suits' }, ...tiles.slice(HAND_TYPE_IDS.length))),
    say,
    h('div', { class: 'fx-types__btns' },
      h('button', { class: 'fx-modal__cancel', type: 'button', onClick: () => close() }, 'NOT YET'),
      go),
  );
  pick(null);
  backdrop.appendChild(card);

  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  };
  window.addEventListener('keydown', onKey);
  requestAnimationFrame(() => tiles[0]?.focus());

  return backdrop;
}
