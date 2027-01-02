/**
 * JobDoneModal — "JOB DONE!": the Pit Boss hands over a reward box.
 *
 * It arrives by itself, often while SHUFFLE is being pressed over and over,
 * so only its own two buttons close it: not the backdrop, Esc or Space. They
 * sit clear of SHUFFLE and ignore presses for a moment (ARM_MS), in case one
 * was already on its way.
 */
import { CHALLENGES, type ChallengeId } from '../game/challenges';
import { autoOn } from '../game/prestigePerks';
import type { GameState } from '../game/state';
import { h } from '../utils/dom';
import { staffPortrait } from './CasinoFloor';
import { helpFirst } from './helpFirst';
import type { Destination } from './NewsBubble';
import { tagBox } from './tagBox';

const ARM_MS = 600;
/** Lets the last shuffle land before it opens. */
const FIRST_MS = 900;
const CHECK_MS = 300;
/** Anything that already has the player's attention. */
const BUSY = '.fx-modal, .modal-backdrop, .rf-cel, .tut-overlay, .title-screen, .ms-party, .ms-pool, .fx-pop';

interface Job { defId: ChallengeId; tableId: number }

export function attachJobDone(state: GameState, onGo: (to: Destination) => void): void {
  let due: Job | null = null;
  let timer = 0;
  const check = (): void => {
    // The box may have been opened from the Back Office in the meantime.
    if (!state.pit.boxes) due = null;
    if (!due) return;
    if (document.hidden || state.bonusRun || document.querySelector(BUSY) || helpFirst()) {
      timer = window.setTimeout(check, CHECK_MS);
      return;
    }
    show(state, due, onGo);
    due = null;
  };
  state.events.on('challenge', ({ phase, tableId, defId }) => {
    // Pit Boss Runs (platinum) opens the boxes by itself.
    if (phase !== 'complete' || autoOn(state, 'pit')) return;
    due = { defId, tableId };
    window.clearTimeout(timer);
    timer = window.setTimeout(check, FIRST_MS);
  });
}

function show(state: GameState, { defId, tableId }: Job, onGo: (to: Destination) => void): void {
  const before = document.activeElement as HTMLElement | null;
  const openedAt = performance.now();
  const armed = (): boolean => performance.now() - openedAt >= ARM_MS;
  function close(): void {
    document.removeEventListener('keydown', onKey, true);
    root.remove();
    before?.focus?.({ preventScroll: true });
  }
  const button = (cls: string, label: string, fn?: () => void): HTMLElement =>
    h('button', { class: cls, type: 'button', onClick: () => { if (armed()) { close(); fn?.(); } } }, label);
  const n = state.pit.boxes;
  const card = h('div', { class: 'fx-modal__card', role: 'alertdialog', tabIndex: -1, aria: { modal: 'true', labelledby: 'fx-jobdone-title' } },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '◎'),
      h('h2', { id: 'fx-jobdone-title' }, 'JOB DONE!')),
    h('div', { class: 'fx-jobdone__body' },
      h('div', { class: 'fx-hire__who' }, staffPortrait('pit')),
      h('p', {}, `That's ${CHALLENGES[defId].name} finished at Table ${tableId}, boss. Here's your reward box!`)),
    tagBox(n > 1 ? `REWARD BOXES · ${n} TO OPEN` : 'YOUR REWARD BOX', 'gold',
      h('div', { class: 'fx-jobdone__prize' },
        h('i', { class: 'fx-boxicon fx-boxicon--big is-gold', aria: { hidden: 'true' } }),
        h('span', {}, 'Inside: a Lucky Charm or the JACKPOT. It waits in the Back Office until you open it.'))),
    h('div', { class: 'fx-hire__foot' },
      button('fx-modal__cancel fx-hire__no', 'DISMISS'),
      button('fx-hire__yes', 'GO TO BOXES', () => onGo({ view: 'manage', office: 'tables', find: '.fx-lucky__boxes' }))));
  const root = h('div', { class: 'fx-modal fx-jobdone' }, card);
  // Nothing behind it hears a key. Tab moves between the buttons, and only a
  // fresh press of Enter or Space on one of them counts.
  const onKey = (e: KeyboardEvent): void => {
    e.stopImmediatePropagation();
    const stops = [...card.querySelectorAll<HTMLElement>('button')];
    const at = stops.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Tab') {
      e.preventDefault();
      stops[at < 0 ? (e.shiftKey ? stops.length - 1 : 0) : (at + 1) % stops.length]?.focus();
    } else if (at < 0 || e.repeat) e.preventDefault();
  };
  document.addEventListener('keydown', onKey, true);
  document.body.appendChild(root);
  card.focus({ preventScroll: true });
}
