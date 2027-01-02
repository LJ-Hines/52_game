/**
 * sectionPages: on phones, a section of a storefront tab (ui/storefront.ts)
 * that is taller than the screen is cut into pages, with ◀ PAGE 1 / 3 ▶ at its
 * foot. Boxes (or rows) stay whole. On PC everything shows and the page scrolls
 * if it has to.
 */
import { h } from '../utils/dom';
import { COMPACT_CARDS_MQ } from './paneKit';

export function sectionPages(root: HTMLElement, counter: HTMLElement, o: {
  /** What a section is cut between. */
  items: string;
  /** Something to start with, then a boxed list of rows of one height: the last
   *  page is filled up with the rows before it. */
  rows?: boolean;
}): { lay: () => void; off: () => void } {
  const mq = window.matchMedia(COMPACT_CARDS_MQ);
  let page = 0;
  let pages = 1;
  let shown = '';
  const turn = (by: number, label: string, glyph: string): HTMLButtonElement => h('button', {
    class: 'fx-vault__turn', type: 'button', aria: { label }, onClick: () => { page += by; lay(); },
  }, glyph) as HTMLButtonElement;
  const back = turn(-1, 'Previous page', '◀');
  const next = turn(1, 'Next page', '▶');
  const count = h('span', {}, '');
  const foot = h('div', { class: 'fx-vault__pages' }, back, count, next);

  const hide = (el: HTMLElement, off: boolean): void => { el.classList.toggle('fx-cut', off); };

  function lay(): void {
    const sec = counter.querySelector<HTMLElement>('.fx-shelf:not([hidden])');
    if (!sec || !root.isConnected) return;
    // The phone's keyboard shrinks the screen: don't page the text box away.
    if (root.querySelector('input:not([type="checkbox"], [type="range"]):focus')) return;
    const slug = sec.dataset.shelf ?? '';
    if (slug !== shown) { shown = slug; page = 0; }
    const items = [...sec.querySelectorAll<HTMLElement>(o.items)];
    for (const el of items) hide(el, false);
    foot.remove();
    pages = 1;
    if (!mq.matches || items.length < 2) return; // (one box: nothing to cut)

    // Where the section should end: the foot of the screen.
    const style = getComputedStyle(root);
    const end = root.getBoundingClientRect().top + parseFloat(style.minHeight) - parseFloat(style.paddingBottom);
    const over = (): number => sec.getBoundingClientRect().bottom - end;
    if (!(over() > 1)) return;
    sec.appendChild(foot);
    const tops = items.map((el) => el.getBoundingClientRect().top);
    const last = items[items.length - 1]!.getBoundingClientRect().bottom;
    const room = last - tops[0]! - over();
    // Later pages of rows still have their box's heading over them.
    const head = o.rows ? tops[1]! - items[1]!.closest('.fx-tagbox')!.getBoundingClientRect().top : 0;
    const cuts = [0];
    items.forEach((el, i) => {
      const from = cuts[cuts.length - 1]!;
      if (i > from && el.getBoundingClientRect().bottom - tops[from]! > room - (from ? head : 0) + 1) cuts.push(i);
    });
    pages = cuts.length;
    page = Math.max(0, Math.min(page, pages - 1));
    let from = cuts[page]!;
    const to = cuts[page + 1] ?? items.length;
    if (o.rows && page > 0 && page === pages - 1) {
      const fits = Math.floor((room - head + 1) / ((last - tops[1]!) / (items.length - 1)));
      from = Math.max(1, Math.min(from, items.length - fits));
    }
    items.forEach((el, i) => hide(el, i < from || i >= to));
    if (pages === 1) { foot.remove(); return; }
    count.textContent = `PAGE ${page + 1} / ${pages}`;
    back.disabled = page === 0;
    next.disabled = page === pages - 1;
  }

  // (After storefront.ts has set --room.)
  const soon = (): void => { requestAnimationFrame(lay); };
  const ro = new ResizeObserver(soon);
  ro.observe(document.documentElement);
  ro.observe(root);
  mq.addEventListener('change', soon);
  return { lay, off: () => { ro.disconnect(); mq.removeEventListener('change', soon); } };
}
