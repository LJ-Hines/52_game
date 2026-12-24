/**
 * MasteryModal — the choice that comes with every collection lap after the
 * first: one hand to pay 10% more on every table, for good (game/laps.ts).
 * LATER, Esc or the backdrop keeps the pick; the Hands page offers it again.
 */
import type { GameState } from '../game/state';
import type { HandType } from '../core/types';
import { BOOST_HANDS, BOOST_LOOK } from '../game/boosts';
import { CASINO_BONUSES, HAND_TYPE_IDS } from '../game/casinos';
import { payTablesUnlocked } from '../game/payTables';
import { MASTERY_MAX, MASTERY_STEP, masterHand, masteryOf, masteryPicks } from '../game/laps';
import { h } from '../utils/dom';
import { tagBox } from './tagBox';
import { typeEmblem } from './typeEmblem';

const pct = (n: number): string => `+${Math.round(MASTERY_STEP * n * 100)}%`;

export function MasteryModal({ state }: { state: GameState }): HTMLElement {
  const previousFocus = document.activeElement as HTMLElement | null;
  const backdrop = h('div', { class: 'fx-modal fx-types fx-mastery' });
  let picked: HandType | null = null;

  function close(): void {
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    previousFocus?.focus?.();
  }

  const grid = h('div', { class: 'fx-types__grid' });
  const say = h('div', { class: 'fx-types__say', aria: { live: 'polite' } });
  const go = h('button', {
    class: 'fx-types__go', type: 'button',
    onClick: () => {
      if (!picked || !masterHand(state, picked)) return;
      // Laps finished while away can leave more than one to choose.
      if (masteryPicks(state) > 0) pick(null); else close();
    },
  }) as HTMLButtonElement;

  function pick(hand: HandType | null): void {
    picked = hand;
    grid.replaceChildren(...BOOST_HANDS.map((t) => {
      const id = HAND_TYPE_IDS.find((x) => CASINO_BONUSES[x].target === t)!;
      const felt = CASINO_BONUSES[id].felt;
      const n = masteryOf(state, t);
      return h('button', {
        class: 'fx-type', type: 'button', disabled: n >= MASTERY_MAX, dataset: { hand: t },
        style: { '--felt': felt[1], '--felt-hi': felt[0], '--felt-lo': felt[2] },
        aria: { pressed: String(t === hand) },
        onClick: () => pick(t),
      },
        typeEmblem(id),
        h('b', {}, t),
        h('em', {}, n >= MASTERY_MAX ? 'MAX' : n ? pct(n) : ''));
    }));
    const left = masteryPicks(state);
    go.disabled = !hand;
    if (!hand) {
      say.replaceChildren(
        h('b', {}, left > 1 ? `${left} hands to master` : 'Pick a hand to master'),
        h('span', {}, `It pays 10% more on every table, for good. The same hand can be mastered ${MASTERY_MAX} times.`));
      go.textContent = 'PICK A HAND';
      return;
    }
    const n = masteryOf(state, hand);
    say.replaceChildren(
      h('b', {}, `${BOOST_LOOK[hand as keyof typeof BOOST_LOOK].plural} pay ${pct(n + 1)}`),
      h('span', {}, `On every table, through every cash-out.${n ? ` Up from ${pct(n)}.` : ''}`));
    go.textContent = `MASTER ${hand.toUpperCase()}`;
    grid.querySelector<HTMLElement>(`[data-hand="${hand}"]`)?.focus({ preventScroll: true });
  }
  pick(null);

  backdrop.appendChild(h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: 'fx-mastery-title' } },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '★'),
      h('h2', { id: 'fx-mastery-title' }, 'MASTER A HAND')),
    h('p', {}, `You found every hand again, and this is yours for it.${payTablesUnlocked(state) ? ' Every table has a new free point on its pay table too.' : ''}`),
    tagBox('POKER HANDS', 'brass', grid),
    say,
    h('div', { class: 'fx-types__btns' },
      h('button', { class: 'fx-modal__cancel', type: 'button', onClick: () => close() }, 'LATER'),
      go),
  ));

  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.code === 'Space') e.stopPropagation();
  };
  window.addEventListener('keydown', onKey);
  requestAnimationFrame(() => grid.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true }));
  return backdrop;
}
