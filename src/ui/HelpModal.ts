/**
 * HelpModal — the ? button: every walkthrough the player has unlocked so far,
 * to be shown again. It starts with just the basics and grows as they play
 * (unlockedHelps in Introductions.ts). What's still locked isn't named, only
 * that there's more to come.
 */
import type { GameState } from '../game/state';
import { h } from '../utils/dom';
import { unlockedHelps } from './Introductions';

export function HelpModal({ state }: { state: GameState }): HTMLElement {
  const previousFocus = document.activeElement as HTMLElement | null;
  const { helps, more } = unlockedHelps(state);
  const backdrop = h('div', { class: 'fx-modal fx-helps' });

  function close(): void {
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    previousFocus?.focus?.();
  }

  const list = h('div', { class: 'fx-helps__list' }, ...helps.map((x) => h('button', {
    class: 'fx-helps__btn', type: 'button',
    onClick: () => { close(); x.replay(); },
  }, h('span', {}, x.name), h('i', { aria: { hidden: 'true' } }, '▶'))));

  backdrop.appendChild(h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: 'fx-helps-title' } },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '?'),
      h('h2', { id: 'fx-helps-title' }, 'HELP')),
    h('p', {}, 'Pick one and we\'ll walk you through it again.'),
    list,
    more ? h('p', { class: 'fx-helps__more' }, 'More joins this list as you unlock it.') : null,
    h('div', { class: 'fx-hire__foot' },
      h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick: () => close() }, 'CLOSE')),
  ));
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  };
  window.addEventListener('keydown', onKey);
  requestAnimationFrame(() => list.querySelector<HTMLElement>('button')?.focus({ preventScroll: true }));
  return backdrop;
}
