/**
 * PayTableModal — one table's pay table (opened by the Casino Manager).
 * A slider per hand: one notch left pays it 10% less and frees a point, each
 * notch right spends a point for +10%. A slider stops where the free points run
 * out; the bright part of its track shows how far that is. The number on the
 * right is what the hand pays here with the table's types counted in.
 *
 * Rows are built once and updated in place, so a slider is never replaced
 * under the finger that's moving it.
 */
import type { GameState } from '../game/state';
import type { HandType } from '../core/types';
import { PAY_HANDS, PAY_STEP, paySteps, payPoints, payReach, payTop, setPaySteps, resetPayTable } from '../game/payTables';
import { charmMult } from '../game/tables';
import { handColor } from './handColors';
import { h } from '../utils/dom';
import { boxTag, tagBoxClass } from './tagBox';

/** Dispatch on the open window to close it (the tour stepping back). */
export const PAY_TABLE_CLOSE_EVENT = 'fx:pay-close';

interface Deps { state: GameState; tableId: number; onClose?: () => void }

const HINT = 'Slide a hand left to free a point. Slide another right to spend it.';
const NO_POINTS = 'No free points. Slide another hand left first.';

const pct = (steps: number): string => `${steps > 0 ? '+' : ''}${Math.round(steps * PAY_STEP * 100)}%`;

export function PayTableModal({ state, tableId, onClose }: Deps): HTMLElement {
  const previousFocus = document.activeElement as HTMLElement | null;
  const top = payTop(state);
  const free = h('b', { class: 'fx-pay__free' }, '');
  const note = h('p', { class: 'fx-pay__note', aria: { live: 'polite' } }, HINT);
  const pool = h('div', { class: `${tagBoxClass('gold')} fx-pay__pool` }, boxTag('FREE POINTS'), free, note);
  const rows = PAY_HANDS.map(row);

  const backdrop = h('div', { class: 'fx-modal fx-hire fx-paytable' },
    h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: 'fx-pay-title' } },
      h('div', { class: 'fx-modal__bar' }, h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '☰'), h('h2', { id: 'fx-pay-title' }, `TABLE ${tableId} · PAY TABLE`)),
      pool,
      h('div', { class: 'fx-pay' }, ...rows.map((r) => r.el)),
      h('div', { class: 'fx-hire__foot' },
        h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick: () => { resetPayTable(state, tableId); say(false); sync(); } }, 'RESET'),
        h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => close() }, 'DONE'),
      ),
    ),
  );

  function row(hand: HandType): { el: HTMLElement; sync: () => void } {
    const types = state.tableById(tableId)?.charms ?? [];
    const type = types.length ? charmMult(types, hand, state.achievementTiers['casino_owner'] ?? 0) : 1;
    const range = h('input', {
      type: 'range', min: '-1', max: String(top), step: '1',
      class: 'fx-vol__range fx-pay__range',
      aria: { label: `${hand} pay` },
      onInput: () => {
        const asked = Number(range.value);
        const got = setPaySteps(state, tableId, hand, asked);
        say(asked > got);
        sync();
      },
    }) as HTMLInputElement;
    const change = h('span', { class: 'fx-pay__val' }, '');
    const total = h('b', { class: 'fx-pay__total', title: type > 1 ? 'What this hand pays here, table type included' : 'What this hand pays here' }, '');
    const el = h('label', { class: 'fx-pay__row', style: { '--hc': handColor(hand), '--steps': String(top + 1) }, dataset: { hand } },
      h('span', { class: 'fx-pay__hand' }, hand.toUpperCase()), change, total, range);
    return {
      el,
      sync: () => {
        const v = paySteps(state, tableId, hand);
        range.value = String(v);
        const text = v === 0 ? '0%' : pct(v);
        const pays = `×${((1 + PAY_STEP * v) * type).toFixed(2)}`;
        if (change.textContent !== text) change.textContent = text;
        if (total.textContent !== pays) total.textContent = pays;
        range.setAttribute('aria-valuetext', `${text}, pays ${pays}`);
        // Notches from the left end: the handle, and how far it could go.
        range.style.setProperty('--at', String(v + 1));
        range.style.setProperty('--reach', String(payReach(state, tableId, hand) + 1));
        el.classList.toggle('is-cut', v < 0);
        el.classList.toggle('is-up', v > 0);
      },
    };
  }

  /** The line beside the points: how it works, or why a slider stopped. */
  function say(stuck: boolean): void {
    const text = stuck ? NO_POINTS : HINT;
    if (note.textContent !== text) note.textContent = text;
    pool.classList.toggle('is-stuck', stuck);
  }
  function sync(): void {
    const n = payPoints(state, tableId).free;
    free.textContent = String(n);
    free.classList.toggle('is-free', n > 0);
    for (const r of rows) r.sync();
  }
  sync();

  let closed = false;
  function close(): void {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    previousFocus?.focus?.();
    onClose?.();
  }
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
