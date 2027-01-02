/**
 * Ask — the game's own windows in place of the browser's confirm, alert and
 * prompt boxes (styles/ask.css).
 *
 *   ask()      a question: true if the player says yes
 *   tell()     a message with one button
 *   askText()  a box to paste into: the text, or null
 *   showText() text to copy by hand, when the clipboard is blocked
 *
 * ✕, Esc, the backdrop and the quiet button all mean no. Unlike the browser's
 * boxes these don't stop the game, so check again that the thing is still
 * possible once the answer is in.
 */
import { h } from '../utils/dom';

interface Look {
  title: string;
  icon?: string;
  /** Paragraphs, or ready-made boxes (tagBox). */
  body: (string | Node | null)[];
}

function open<T>({ title, icon = '?', body }: Look, no: T, buttons: (done: (v: T) => void) => HTMLElement[], first?: HTMLElement): Promise<T> {
  return new Promise((resolve) => {
    const before = document.activeElement as HTMLElement | null;
    let over = false;
    const done = (v: T): void => {
      if (over) return;
      over = true;
      document.removeEventListener('keydown', onKey, true);
      root.remove();
      before?.focus?.({ preventScroll: true });
      resolve(v);
    };
    const foot = h('div', { class: 'fx-hire__foot' }, ...buttons(done));
    const card = h('div', { class: 'fx-modal__card', role: 'dialog', tabIndex: -1, aria: { modal: 'true', labelledby: 'fx-ask-title' } },
      h('div', { class: 'fx-modal__bar' },
        h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, icon),
        h('h2', { id: 'fx-ask-title' }, title)),
      h('div', { class: 'fx-ask__body' }, ...body.map((x) => (typeof x === 'string' ? h('p', {}, x) : x))),
      foot);
    const root = h('div', { class: 'fx-modal fx-ask', onClick: (e: Event) => { if (e.target === root) done(no); } }, card);
    // Keys stop here, so none of them shuffle, change tab or close what's
    // behind. Tab stays inside the window.
    const onKey = (e: KeyboardEvent): void => {
      e.stopImmediatePropagation();
      if (e.key === 'Escape') { e.preventDefault(); done(no); return; }
      if (e.key !== 'Tab') return;
      const stops = [...card.querySelectorAll<HTMLElement>('button, textarea')];
      const at = stops.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
    };
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(root);
    (first ?? card).focus({ preventScroll: true });
  });
}

const noBtn = (label: string, onClick: () => void): HTMLElement =>
  h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick }, label);
const yesBtn = (label: string, onClick: () => void, danger = false): HTMLElement =>
  h('button', { class: `fx-hire__yes${danger ? ' is-danger' : ''}`, type: 'button', onClick }, label);

export const ask = (o: Look & { yes: string; no?: string; danger?: boolean }): Promise<boolean> =>
  open<boolean>(o, false, (done) => [
    noBtn(o.no ?? 'NOT NOW', () => done(false)),
    yesBtn(o.yes, () => done(true), o.danger),
  ]);

export const tell = (title: string, text: string, icon = '!'): Promise<void> =>
  open<void>({ title, icon, body: [text] }, undefined, (done) => [yesBtn('OK', () => done())]);

const textBox = (label: string, value = ''): HTMLTextAreaElement => {
  const el = h('textarea', { class: 'fx-paper__input fx-ask__text', rows: 4, spellcheck: false, value, aria: { label } });
  el.setAttribute('autocapitalize', 'off');
  return el;
};

export function askText(o: { title: string; text: string; yes: string; icon?: string }): Promise<string | null> {
  const box = textBox(o.title);
  return open<string | null>({ title: o.title, icon: o.icon ?? '✎', body: [o.text, box] }, null, (done) => [
    noBtn('CANCEL', () => done(null)),
    yesBtn(o.yes, () => done(box.value.trim() || null)),
  ], box);
}

export function showText(title: string, text: string, value: string): Promise<void> {
  const box = textBox(title, value);
  box.readOnly = true;
  box.addEventListener('focus', () => box.select());
  return open<void>({ title, icon: '✎', body: [text, box] }, undefined, (done) => [yesBtn('DONE', () => done())], box);
}
