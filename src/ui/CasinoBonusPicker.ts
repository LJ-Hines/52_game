/**
 * CasinoBonusPicker — the table-upgrade charm picker (casino-floor style).
 *
 * Shown when the player upgrades a table that holds 52 decks. Three charm
 * choices, each with a swatch of the felt the table gets; picking one
 * commits via `Purchases.upgradeTable`. "NOT YET", Esc or clicking the
 * backdrop closes it.
 *
 * (File keeps its Casino-era name so existing imports stay unchanged.)
 */
import type { Purchases } from '../game/purchase';
import type { GameState } from '../game/state';
import { CASINO_BONUSES, CASINO_BONUS_IDS, type CasinoBonusType } from '../game/casinos';
import { h } from '../utils/dom';
import { boxTag } from './tagBox';
import { tableLevelMult } from '../game/tables';
import { formatMoney } from '../utils/format';

interface Deps {
  state: GameState;
  purchases: Purchases;
  /** Called after the player picks a charm (or cancels). */
  onClose?: () => void;
}

/** Felt colour each charm gives the table — matches CasinoFloor's CHARM_FELT. */
const SWATCH: Record<CasinoBonusType, string> = {
  flush_10: '#173a57',
  straight_10: '#561c29',
  three_kind_25: '#3b2353',
};
const SHORT_DESC: Record<CasinoBonusType, string> = {
  flush_10: 'Flushes on this table pay +50%.',
  straight_10: 'Straights on this table pay +50%.',
  three_kind_25: 'Three of a Kinds on this table pay double.',
};

export function CasinoBonusPicker({ state, purchases, onClose }: Deps): HTMLElement {
  const table = state.activeTable;
  const cost = purchases.canUpgradeTable().cost;
  const owned = (id: CasinoBonusType): number => table.charms.filter((c) => c === id).length;

  const backdrop = h('div', { class: 'fx-modal' });
  const previousFocus = document.activeElement as HTMLElement | null;

  function close(): void {
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    previousFocus?.focus?.();
    onClose?.();
  }

  function pick(bonus: CasinoBonusType): void {
    purchases.upgradeTable(bonus);
    close();
  }

  const choices = CASINO_BONUS_IDS.map((id) => {
    const n = owned(id);
    // "FLUSH +50%": the hand goes on the tag, the bonus in the box.
    const [name, gain] = CASINO_BONUSES[id].label.toUpperCase().split(' +');
    return h('button', { class: 'fx-modal__choice fx-tagbox', type: 'button', onClick: () => pick(id) },
      h('span', { class: 'fx-modal__swatch', style: { background: SWATCH[id] } }),
      boxTag(name!),
      h('b', { class: 'fx-modal__gain' }, gain ? `+${gain}` : ''),
      h('span', {}, SHORT_DESC[id] + (n ? ` You own ${n}.` : '')),
    );
  });

  const titleId = `fx-upgrade-title-${table.id}`;
  const card = h('div', {
    class: 'fx-modal__card',
    role: 'dialog',
    aria: { modal: 'true', labelledby: titleId },
  },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '★'),
      h('h2', { id: titleId }, `UPGRADE TABLE ${table.id} TO LEVEL ${table.charms.length + 2}`),
    ),
    h('p', {},
      `This table has 52 decks. Upgrading lifts everything it earns to ×${tableLevelMult(table.charms.length + 1).toFixed(1)} (from ×${tableLevelMult(table.charms.length).toFixed(1)}), and the charm you pick adds its bonus on top. The table goes back to 1 deck; level and charms stay for the run. Costs ${formatMoney(cost)}.`),
    h('div', { class: 'fx-modal__choices' }, ...choices),
    h('button', { class: 'fx-modal__cancel', type: 'button', onClick: () => close() }, 'NOT YET'),
  );
  backdrop.appendChild(card);

  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  };
  window.addEventListener('keydown', onKey);
  requestAnimationFrame(() => (choices[0] as HTMLElement | undefined)?.focus());

  return backdrop;
}
