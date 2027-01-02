/**
 * storefront: the frame the Shop, Achievements and Hands tabs share.
 *
 *   ┌ awning ──────────── NAME ─────────────────┐
 *   │ SIGN (is-on) │ the open section:          │
 *   │ SIGN         │ a head, then one line per  │
 *   │ SIGN         │ item (.fx-store__rows)     │
 *   └──────────────┴────────────────────────────┘
 *
 * The tab draws every section into `counter` as `.fx-shelf[data-shelf=slug]`,
 * hidden unless it is the open one, so tours and news can find what they
 * point at; pointing at something in a closed section opens it.
 * Look: styles/shop.css.
 */
import { h } from '../utils/dom';
import { onTurnTo } from './phonePager';

export interface SectionSign {
  slug: string;
  name: string;
  /** The little picture (windowArt / handArt). */
  art: () => (Node | null)[];
  /** Green badge: how many things in there want you now. */
  ready?: number;
  /** Something in there opened or was finished since it was last looked at
   *  (a number: how many). */
  fresh?: boolean | number;
  /** Small count under the name, such as 3/9. */
  note?: string;
  /** What a screen reader says (default: the name). */
  label?: string;
}

/** The section each tab was on, for as long as the game is open. */
const lastOpen = new Map<string, string>();

export function Storefront(o: {
  id: string;
  /** Classes for the tab's root. */
  cls: string;
  title: string;
  label: string;
  /** A different section was opened: redraw. */
  onOpen: () => void;
}): {
  root: HTMLElement;
  counter: HTMLElement;
  open: () => string;
  show: (slug: string) => void;
  /** Before the first draw: open on this section. */
  startOn: (slug: string) => void;
  setTitle: (text: string) => void;
  /** Redraw the signs if they changed. `extra` goes under them, and is redrawn with `extraKey`. */
  setSigns: (signs: SectionSign[], extra?: () => HTMLElement[], extraKey?: unknown) => void;
  off: () => void;
} {
  const title = h('div', { class: 'fx-store__name', role: 'heading', aria: { level: '2' } }, o.title);
  const signsEl = h('div', { class: 'fx-store__signs', role: 'tablist', aria: { label: o.label } });
  const counter = h('div', { class: 'fx-store__counter' });
  const root = h('div', { class: `view fx-store ${o.cls}` },
    h('div', { class: 'fx-store__awning', aria: { hidden: 'true' } }),
    title,
    h('div', { class: 'fx-store__floor' }, signsEl, counter));

  const open = (): string => lastOpen.get(o.id) ?? '';
  function show(slug: string): void {
    if (open() === slug) return;
    lastOpen.set(o.id, slug);
    o.onOpen();
    root.scrollTop = 0;
    if (window.scrollY > 0) window.scrollTo(0, 0);
  }

  let key = '';
  function setSigns(signs: SectionSign[], extra?: () => HTMLElement[], extraKey?: unknown): void {
    if (!signs.some((s) => s.slug === open())) lastOpen.set(o.id, signs[0]!.slug);
    const k = JSON.stringify([signs, open(), extraKey]);
    if (k === key) return;
    key = k;
    const had = signsEl.contains(document.activeElement);
    signsEl.replaceChildren(...signs.map((s) => {
      const on = s.slug === open();
      return h('button', {
        class: `fx-store__sign fx-shelf--${s.slug}${on ? ' is-on' : ''}`, type: 'button', role: 'tab',
        aria: { selected: String(on), label: `${s.label ?? s.name}${s.fresh ? ', something new' : ''}` },
        dataset: { section: s.slug }, onClick: () => show(s.slug),
      },
        h('span', { class: 'fx-store__pic', aria: { hidden: 'true' } }, ...s.art()),
        h('b', {}, s.name, s.note ? h('small', {}, s.note) : null),
        h('em', { hidden: !s.ready, aria: { hidden: 'true' } }, String(s.ready ?? 0)),
        s.fresh ? h('i', { class: 'fx-store__new', aria: { hidden: 'true' } }, typeof s.fresh === 'number' ? `${s.fresh} NEW` : 'NEW') : null);
    }), ...(extra?.() ?? []));
    if (had) signsEl.querySelector<HTMLElement>('.is-on')?.focus();
  }

  onTurnTo(root, (el) => {
    const slug = el.closest<HTMLElement>('.fx-shelf[data-shelf]')?.dataset.shelf;
    if (slug) show(slug);
  });

  // Phones: the list stretches to the bottom of the screen (--room).
  const fit = (): void => root.style.setProperty('--room', `${Math.floor(window.innerHeight - root.getBoundingClientRect().top - window.scrollY)}px`);
  const ro = new ResizeObserver(fit);
  ro.observe(document.documentElement);
  const top = document.querySelector('.fx-top');
  if (top) ro.observe(top);
  requestAnimationFrame(fit);
  window.addEventListener('resize', fit);

  return {
    root, counter, open, show, setSigns,
    startOn: (slug) => { lastOpen.set(o.id, slug); },
    setTitle: (text) => { if (title.textContent !== text) title.textContent = text; },
    off: () => { ro.disconnect(); window.removeEventListener('resize', fit); },
  };
}

/** One section: an optional head, its rows, and a line about it. */
export function storeSection(o: { slug: string; title: string; open: boolean; head?: (Node | null)[]; body: Node; about?: string }): HTMLElement {
  return h('section', {
    class: `fx-shelf fx-shelf--${o.slug}`, role: 'tabpanel', aria: { label: o.title },
    dataset: { shelf: o.slug }, hidden: !o.open,
  },
    o.head ? h('div', { class: 'fx-store__head' }, ...o.head) : null,
    o.body,
    o.about ? h('p', { class: 'fx-store__about' }, o.about) : null);
}

/** A headline count in a section's head, filling up like a bar. Painted by setSum. */
export function sumBox(name: string, label: string, cls = ''): HTMLElement {
  return h('div', { class: `fx-store__sum ${cls}`.trim(), dataset: { sum: name } },
    h('i', { aria: { hidden: 'true' } }), h('small', {}, label), h('b', {}, h('span', {}), h('em', {})));
}
/** `more` follows the count, and is the first to go on narrow phones. */
export function setSum(host: HTMLElement, name: string, text: string, fill?: number, more = ''): void {
  host.querySelectorAll<HTMLElement>(`[data-sum="${name}"]`).forEach((el) => {
    for (const [sel, t] of [['b > span', text], ['b > em', more && ` · ${more}`]] as const) {
      const n = el.querySelector(sel)!;
      if (n.textContent !== t) n.textContent = t;
    }
    if (fill === undefined) return;
    const w = `${Math.round(Math.max(0, Math.min(1, fill)) * 1000) / 10}%`;
    const bar = el.querySelector<HTMLElement>('i')!;
    if (bar.style.width !== w) bar.style.width = w;
  });
}
