/**
 * PayTableModal — one table's pay table (unlocked by the full Hands
 * collection). Cut a hand by 10% to free a point; put points on other
 * hands for +10% each. Shows what each hand pays on this table once its
 * types are counted in, so the combos are easy to see.
 */
import type { GameState } from '../game/state';
import type { HandType } from '../core/types';
import {
  PAY_HANDS, PAY_STEP, PAY_MAX, paySteps, payPoints, setPayCut, addPayPoint, removePayPoint, resetPayTable,
} from '../game/payTables';
import { rewardLaps } from '../game/laps';
import { charmMult } from '../game/tables';
import { handColor } from './handColors';
import { h } from '../utils/dom';
import { boxTag, tagBoxClass } from './tagBox';

/** Dispatch on the open window to close it (the tour stepping back). */
export const PAY_TABLE_CLOSE_EVENT = 'fx:pay-close';

interface Deps { state: GameState; tableId: number; onClose?: () => void }

const pct = (x: number): string => `${x > 0 ? '+' : ''}${Math.round(x * 100)}%`;

export function PayTableModal({ state, tableId, onClose }: Deps): HTMLElement {
  const previousFocus = document.activeElement as HTMLElement | null;
  const backdrop = h('div', { class: 'fx-modal fx-hire fx-paytable' });
  const body = h('div', { class: 'fx-pay' });
  const note = h('p', { class: 'fx-pay__note', aria: { live: 'polite' } }, '');
  const pointsEl = h('div', { class: 'fx-pay__points' });
  backdrop.appendChild(h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: 'fx-pay-title' } },
    h('div', { class: 'fx-modal__bar' }, h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '☰'), h('h2', { id: 'fx-pay-title' }, `TABLE ${tableId} · PAY TABLE`)),
    h('p', { class: 'fx-pay__intro' }, 'Cut a hand by 10% on this table to free a point. Each point adds +10% to another hand here. It all multiplies with this table\'s type and level, and stays through every cash-out.'
      + (rewardLaps(state) > 0 ? ` Collection laps have given you ${rewardLaps(state)} free point${rewardLaps(state) === 1 ? '' : 's'} on every table.` : '')),
    pointsEl, body, note,
    h('div', { class: 'fx-hire__foot' },
      h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick: () => { resetPayTable(state, tableId); render(); } }, 'RESET'),
      h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => close() }, 'DONE'),
    ),
  ));

  let closed = false;
  function close(): void {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    previousFocus?.focus?.();
    onClose?.();
  }
  function act(r: { ok: boolean; reason?: string }): void {
    note.textContent = r.ok ? '' : (r as { reason: string }).reason;
    render();
  }

  function row(hand: HandType): HTMLElement {
    const v = paySteps(state, tableId, hand);
    const cut = v === -1;
    const pay = 1 + PAY_STEP * v;
    const t = state.tableById(tableId);
    const charm = t && t.charms.length ? charmMult(t.charms, hand, state.achievementTiers['casino_owner'] ?? 0) : 1;
    const total = pay * charm;
    return h('div', { class: `fx-pay__row${cut ? ' is-cut' : v > 0 ? ' is-up' : ''}`, style: { '--hc': handColor(hand) }, dataset: { hand } },
      h('b', { class: 'fx-pay__hand' }, hand.toUpperCase()),
      h('button', {
        class: `fx-pay__cut${cut ? ' is-on' : ''}`, type: 'button', disabled: v > 0,
        title: cut ? 'Undo the cut (takes the point back)' : v > 0 ? 'Take its points off first' : 'Pay this hand 10% less here and free a point',
        aria: { pressed: String(cut) },
        onClick: () => act(setPayCut(state, tableId, hand, !cut)),
      }, cut ? 'CUT −10%' : 'CUT'),
      h('span', { class: 'fx-pay__step' },
        h('button', { type: 'button', class: 'fx-pay__btn', disabled: v <= 0, aria: { label: `Take a point off ${hand}` }, onClick: () => act(removePayPoint(state, tableId, hand)) }, '−'),
        h('span', { class: 'fx-pay__val' }, v === 0 ? '0%' : pct(PAY_STEP * v)),
        h('button', { type: 'button', class: 'fx-pay__btn', disabled: cut || v >= PAY_MAX || payPoints(state, tableId).free < 1, aria: { label: `Put a point on ${hand}` }, onClick: () => act(addPayPoint(state, tableId, hand)) }, '+'),
      ),
      h('span', { class: 'fx-pay__total', title: charm > 1 ? `Pay table ×${pay.toFixed(2)} × this table's type ×${charm.toFixed(2)}` : 'Pay table multiplier on this table' },
        `×${total.toFixed(2)}`, charm > 1 ? h('small', {}, 'WITH TYPE') : null),
    );
  }

  function render(): void {
    const p = payPoints(state, tableId);
    pointsEl.replaceChildren(
      h('div', { class: tagBoxClass('green') }, boxTag('FREE POINTS'), h('b', { class: p.free > 0 ? 'is-free' : '' }, String(p.free))),
      h('div', { class: tagBoxClass('red') }, boxTag('HANDS CUT'), h('b', {}, String(p.cuts))),
      h('div', { class: tagBoxClass('mint') }, boxTag('PLACED'), h('b', {}, String(p.placed))),
    );
    body.replaceChildren(...PAY_HANDS.map(row));
  }
  render();

  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.code === 'Space') e.stopPropagation();
  };
  window.addEventListener('keydown', onKey);
  backdrop.addEventListener(PAY_TABLE_CLOSE_EVENT, close);
  // Without scrolling, so a phone opens it at the top.
  requestAnimationFrame(() => backdrop.querySelector<HTMLElement>('.fx-hire__yes')?.focus({ preventScroll: true }));
  return backdrop;
}
