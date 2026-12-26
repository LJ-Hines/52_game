/**
 * FMLessonModal — the Floor Manager teaches a new duty as the floor grows:
 *   hot      (3 tables)  "TABLE N IS HOT!" calls start
 *   visitors (4 tables, after the first Rush Hour) random guests start;
 *            GOT IT walks the first one in
 * GOT IT (or Esc) marks the lesson heard, which switches the feature on.
 * Popularity (4 tables) is a walkthrough instead: playLesson in StaffTours.ts.
 */
import type { GameState } from '../game/state';
import { HOT, LESSONS, type Lesson } from '../game/floorManager';
import { introVisitor } from '../game/visitors';
import { h } from '../utils/dom';
import { stepAside } from './helpFirst';
import { tagBox } from './tagBox';

/** One tagged box per duty, with an optional RIGHT NOW box first. */
export function dutyBoxes(rows: [string, string][], now: HTMLElement[] = []): HTMLElement {
  const nowBox = now.length ? tagBox('RIGHT NOW', 'green', h('ul', {}, ...now)) : null;
  nowBox?.classList.add('is-wide');
  return h('div', { class: 'fx-duties' }, nowBox, ...rows.map(([k, v]) => tagBox(k, 'brass', h('p', {}, v))));
}

export function FMLessonModal({ state, lesson, onClose }: { state: GameState; lesson: Exclude<Lesson, 'popularity'>; onClose?: () => void }): HTMLElement {
  const previousFocus = document.activeElement as HTMLElement | null;
  const copy: Record<Exclude<Lesson, 'popularity'>, { quote: string; head: string; text: string }> = {
    hot: {
      quote: `"${LESSONS.hot} tables now, boss! Busy enough that some tables run hot. I'll call them out for you."`,
      head: 'HOT TABLES',
      text: `Every few minutes I'll shout "TABLE N IS HOT!" and that table lights up on the floor. Sit down at it within ${HOT.callMs / 1000} seconds and it pays ×${HOT.mult} for ${HOT.boostMs / 1000} seconds.`,
    },
    visitors: {
      quote: '"What a crowd! Word\'s getting around town now, so we\'ll start getting guests. In fact, here comes the first one."',
      head: 'VISITORS',
      text: 'Every few minutes a guest walks in: a High Roller, the Cash Prize host and others. Click them (or the "IS HERE" sign) to hear their offer. They don\'t wait around for long. Valet Parking in the Shop brings them sooner.',
    },
  };
  const c = copy[lesson];
  stepAside();
  const backdrop = h('div', { class: 'fx-modal fx-hire fx-lesson' });
  let closed = false;
  function close(): void {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    state.fmLessons[lesson] = true;
    state.markChanged();
    if (lesson === 'visitors' && introVisitor(state)) {
      state.events.emit('toast', { message: '🎩 A GUEST HAS ARRIVED · click them on the floor to hear their offer', variant: 'info' });
    }
    previousFocus?.focus?.();
    onClose?.();
  }
  const ok = h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => close() }, 'GOT IT') as HTMLButtonElement;
  const titleId = `fx-lesson-${lesson}`;
  backdrop.appendChild(h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: titleId } },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, lesson === 'hot' ? '🔥' : '🎩'),
      h('h2', { id: titleId }, `FLOOR MANAGER · NEW: ${c.head}`),
    ),
    h('div', { class: 'fx-hire__body' },
      h('div', { class: 'fx-hire__badge fx-hire__badge--floor', aria: { hidden: 'true' } }, h('b', {}, 'FM'), h('span', {}, 'NEW DUTY')),
      h('div', { class: 'fx-hire__copy' },
        h('p', {}, c.quote),
      ),
    ),
    dutyBoxes([[c.head, c.text]]),
    h('div', { class: 'fx-hire__foot' }, ok),
  ));
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey);
  requestAnimationFrame(() => ok.focus());
  return backdrop;
}
