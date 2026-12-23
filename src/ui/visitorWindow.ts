/**
 * The window every paying visitor talks to you in: title bar, body, and the
 * rules they share. Nothing is taken until you commit; before that MAYBE
 * LATER / Esc / the backdrop keeps them waiting and NOT TONIGHT sends them
 * away; once you've paid, the window stays until it's settled.
 */
import type { GameState } from '../game/state';
import { engageVisitor, releaseVisitor, dismissVisitor } from '../game/visitors';
import { h } from '../utils/dom';

export interface VisitorWindow {
  el: HTMLElement;
  body: HTMLElement;
  /** 'open' = nothing paid yet; 'playing' = paid, locked; 'done' = settled. */
  mode: 'open' | 'playing' | 'done';
  close(): void;
  btn(label: string, onClick: () => void, cls?: string): HTMLButtonElement;
  /** Focus the first button that can be pressed. */
  focusFirst(): void;
  /** MAYBE LATER / NOT TONIGHT. */
  foot(): HTMLElement;
  /** The result box with a DONE button under it. */
  result(won: boolean, title: string, text: string, doneLabel?: string): HTMLElement;
}

export function visitorWindow(o: {
  state: GameState; id: string; title: string; icon: string;
  /** Runs once as the window closes, before the visitor walks off. */
  beforeClose?: () => void;
  onClose?: () => void;
}): VisitorWindow {
  const { state } = o;
  engageVisitor(state);
  const previousFocus = document.activeElement as HTMLElement | null;
  const body = h('div', { class: 'fx-gamble__body' });
  const titleId = `fx-deal-${o.id}`;
  const el = h('div', { class: `fx-modal fx-gamble fx-deal fx-deal--${o.id}` },
    h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: titleId } },
      h('div', { class: 'fx-modal__bar' },
        h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, o.icon),
        h('h2', { id: titleId }, o.title),
      ),
      body,
    ),
  );

  let closed = false;
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && win.mode !== 'playing') { e.preventDefault(); e.stopPropagation(); win.close(); }
  };
  const win: VisitorWindow = {
    el, body, mode: 'open',
    close() {
      if (closed) return;
      closed = true;
      window.removeEventListener('keydown', onKey);
      el.remove();
      o.beforeClose?.();
      if (win.mode === 'open') releaseVisitor(state);
      else dismissVisitor(state);
      previousFocus?.focus?.();
      o.onClose?.();
    },
    btn: (label, onClick, cls = 'fx-gamble__btn') => h('button', { class: cls, type: 'button', onClick }, label),
    focusFirst() {
      requestAnimationFrame(() => body.querySelector<HTMLElement>('button:not([disabled])')?.focus());
    },
    foot: () => h('div', { class: 'fx-gamble__foot' },
      win.btn('MAYBE LATER', () => win.close(), 'fx-modal__cancel fx-gamble__alt'),
      win.btn('NOT TONIGHT', () => { win.mode = 'done'; win.close(); }, 'fx-modal__cancel'),
    ),
    result(won, title, text, doneLabel = 'DONE') {
      win.mode = 'done';
      const done = win.btn(doneLabel, () => win.close(), 'fx-modal__cancel');
      window.setTimeout(() => done.focus(), 30);
      return h('div', { class: 'fx-gamble__end' },
        h('div', { class: `fx-gamble__result ${won ? 'is-win' : 'is-lose'}`, aria: { live: 'assertive' } },
          h('b', {}, title), h('span', {}, text)),
        done);
    },
  };
  el.addEventListener('click', (e) => { if (e.target === el && win.mode !== 'playing') win.close(); });
  window.addEventListener('keydown', onKey);
  return win;
}
