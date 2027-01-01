/**
 * PhoneDock — phones, Game tab: one fixed box under the stage whose tabs pick
 * what it shows, so the whole tab fits the screen.
 *
 *   [ GOALS | QUICK SHOP 3 ] [?]
 *   the open one's cards
 *
 * The box is always the same height, so the stage above never moves when you
 * switch. The open tab is remembered while the game is open. GamePanel moves
 * the panels in and out; wider screens don't show the dock.
 */
import { h } from '../utils/dom';
import { onTurnTo } from './phonePager';
import { setFullFloor } from './fullFloor';
import { replayClass } from './replayClass';

export type DockTab = 'goals' | 'shop';
const NAMES: Record<DockTab, string> = { goals: 'GOALS', shop: 'QUICK SHOP' };
const TABS = Object.keys(NAMES) as DockTab[];

let remembered: DockTab = 'goals';

export interface PhoneDock {
  el: HTMLElement;
  /** Where each panel goes. */
  slots: Record<DockTab, HTMLElement>;
  /** The small count on a tab ('' for none); lit when it wants a look. */
  badge(tab: DockTab, text: string, lit: boolean): void;
  /** Flash a tab whose news you can't see because another one is open. */
  nudge(tab: DockTab): void;
}

export function PhoneDock(): PhoneDock {
  const slots = {} as Record<DockTab, HTMLElement>;
  const buttons = {} as Record<DockTab, HTMLButtonElement>;
  const badges = {} as Record<DockTab, HTMLElement>;
  for (const t of TABS) {
    slots[t] = h('div', { class: `fx-dock__slot fx-dock__slot--${t}`, role: 'tabpanel', aria: { label: NAMES[t] } });
    badges[t] = h('span', { class: 'fx-dock__badge' }, '');
    buttons[t] = h('button', {
      class: 'fx-dock__tab', type: 'button', role: 'tab', dataset: { dock: t },
      onClick: () => show(t),
    }, h('span', {}, NAMES[t]), badges[t]) as HTMLButtonElement;
  }
  const el = h('section', { class: 'fx-dock', aria: { label: 'Goals and Quick Shop' } },
    h('div', { class: 'fx-dock__bar' },
      h('div', { class: 'fx-dock__tabs', role: 'tablist' }, ...TABS.map((t) => buttons[t])),
      // App.ts puts the ? help button here.
      h('span', { class: 'fx-dock__help' })),
    h('div', { class: 'fx-dock__body' }, ...TABS.map((t) => slots[t])));

  function paint(): void {
    for (const t of TABS) {
      slots[t].hidden = t !== remembered;
      buttons[t].setAttribute('aria-selected', String(t === remembered));
    }
  }
  function show(t: DockTab): void { remembered = t; paint(); }

  // Tours and news links open the tab that holds what they point at.
  onTurnTo(el, (target) => {
    const t = TABS.find((x) => slots[x].contains(target));
    if (t) { setFullFloor(false); show(t); }
  });
  paint();

  return {
    el, slots,
    badge(t, text, lit) {
      if (badges[t].textContent !== text) badges[t].textContent = text;
      buttons[t].classList.toggle('is-ready', lit);
    },
    nudge(t) { if (slots[t].hidden) replayClass(buttons[t], 'is-nudge'); },
  };
}
