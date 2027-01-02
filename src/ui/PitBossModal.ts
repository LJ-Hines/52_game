/**
 * PitBossModal — click the Pit Boss on the floor.
 *
 * A cork board (styles/job-board.css):
 *   No job running  → three notes, each a job at one of your tables. Press
 *                     one, he walks over, and you're taken to that table as
 *                     the clock starts.
 *   Job running     → its note, with progress and the time left; GO TO
 *                     TABLE or GIVE UP.
 *   On a break      → when the next jobs go up.
 * Below it, what a job wins, with an OPEN button for unopened boxes.
 */
import type { GameState } from '../game/state';
import {
  CHALLENGES, BOX, pitMode, currentOffer, startChallenge, giveUpChallenge,
  fmtGoal, goalText, type ChallengeId, type ChallengeOffer,
} from '../game/challenges';
import { h } from '../utils/dom';
import { formatMoney } from '../utils/format';
import { handArt, windowArt } from './art/cardArt';
import { staffPortrait } from './CasinoFloor';

interface Deps {
  state: GameState;
  onGoTable?: (tableId: number) => void;
  /** A job was picked, and the window has closed. */
  onPicked?: () => void;
  onOpenBox?: () => void;
  onClose?: () => void;
}

/** The picture on a job's note. */
function jobArt(id: ChallengeId): HTMLElement | null {
  switch (id) {
    case 'flush': return handArt('Flush');
    case 'fullhouse': return handArt('Full House');
    case 'quads': return handArt('Four of a Kind');
    case 'straights': return handArt('Straight');
    case 'trips': return handArt('Three of a Kind');
    case 'cash': return windowArt('money_bags', '$')[0]!;
    case 'chain': return windowArt('combo', '⚡')[0]!;
  }
}

const mmss = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function PitBossModal({ state, onGoTable, onPicked, onOpenBox, onClose }: Deps): HTMLElement {
  const previousFocus = document.activeElement as HTMLElement | null;
  const backdrop = h('div', { class: 'fx-modal fx-hire fx-pit' });
  const title = h('h2', { id: 'fx-pit-title' }, 'PIT BOSS');
  const body = h('div', { class: 'fx-pit__body' });
  const foot = h('div', { class: 'fx-hire__foot' });
  backdrop.appendChild(h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: 'fx-pit-title' } },
    h('div', { class: 'fx-modal__bar' }, h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '◎'), title),
    h('div', { class: 'fx-pit__awning', aria: { hidden: 'true' } }),
    body, foot,
  ));

  let closed = false;
  let timer = 0;
  function close(): void {
    if (closed) return;
    closed = true;
    window.clearInterval(timer);
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    previousFocus?.focus?.();
    onClose?.();
  }

  const closeBtn = (label = 'CLOSE'): HTMLElement =>
    h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick: () => close() }, label);

  /** What a job wins, and the boxes still waiting to be opened. */
  function prizeRow(): HTMLElement {
    const n = state.pit.boxes;
    return h('div', { class: 'fx-pit__prize' },
      h('i', { class: 'fx-boxicon is-gold', aria: { hidden: 'true' } }),
      h('span', {}, `Win a reward box. 1 in ${Math.round(1 / BOX.jackpotChance)} pays the `, h('b', {}, `${formatMoney(Math.floor(state.pit.jackpot))} jackpot`)),
      n && onOpenBox
        ? h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => { close(); onOpenBox(); } }, `OPEN ${n}`)
        : null,
    );
  }
  const cork = (...kids: (HTMLElement | null)[]): HTMLElement => h('div', { class: 'fx-pit__cork' }, ...kids);
  const pic = (id: ChallengeId): HTMLElement => h('span', { class: 'fx-pit__pic', aria: { hidden: 'true' } }, jobArt(id));

  /** A job pinned to the board. The whole note is the button. */
  function note(o: ChallengeOffer, i: number): HTMLElement {
    const def = CHALLENGES[o.defId];
    const n = fmtGoal(o);
    return h('button', {
      class: 'fx-pit__note', type: 'button',
      aria: { label: `${def.name}: ${goalText(o)} at Table ${o.tableId} in ${mmss(o.durationMs)}. Take this job` },
      onClick: () => {
        if (startChallenge(state, i)) {
          close();
          onPicked?.();
        }
      },
    },
      pic(o.defId),
      h('b', {}, def.name.toUpperCase()),
      h('em', { class: n.length > 6 ? 'is-long' : '' }, n),
      h('span', { class: 'fx-pit__noun' }, def.noun),
      h('small', {}, h('span', {}, `Table ${o.tableId}`), h('span', {}, mmss(o.durationMs))),
      h('span', { class: 'fx-pit__take' }, 'TAKE'),
    );
  }

  let liveNum: HTMLElement | null = null;
  let liveBar: HTMLElement | null = null;
  let liveSub: HTMLElement | null = null;
  /** Update the clock / progress in place (buttons stay put under the mouse). */
  function tick(): void {
    const a = state.pit.active;
    if (a && liveNum && liveBar && liveSub) {
      const t = `${fmtGoal(a, a.progress)} / ${fmtGoal(a)}`;
      if (liveNum.textContent !== t) liveNum.textContent = t;
      liveBar.style.transform = `scaleX(${Math.max(0, Math.min(1, a.progress / a.target)).toFixed(3)})`;
      liveSub.textContent = `${mmss(a.endsAt - Date.now())} left`;
    } else if (!a && liveSub) {
      liveSub.textContent = mmss(state.pit.cooldownUntil - Date.now());
    }
  }
  function render(): void {
    liveNum = liveBar = liveSub = null;
    const mode = pitMode(state);
    if (mode === 'offer') {
      title.textContent = 'JOB BOARD';
      body.replaceChildren(cork(...currentOffer(state).map(note)), prizeRow());
      foot.replaceChildren(closeBtn('MAYBE LATER'));
    } else if (mode === 'active') {
      const a = state.pit.active!;
      const def = CHALLENGES[a.defId];
      title.textContent = 'JOB ON';
      liveNum = h('em', {}, `${fmtGoal(a, a.progress)} / ${fmtGoal(a)}`);
      liveBar = h('i', { style: { transform: `scaleX(${Math.max(0, Math.min(1, a.progress / a.target)).toFixed(3)})` } });
      liveSub = h('span', {}, `${mmss(a.endsAt - Date.now())} left`);
      body.replaceChildren(
        cork(h('div', { class: 'fx-pit__note is-wide' },
          pic(a.defId),
          h('b', {}, def.name.toUpperCase()),
          h('span', { class: 'fx-pit__noun' }, goalText(a)),
          liveNum,
          h('span', { class: 'fx-pit__bar' }, liveBar),
          h('small', {}, h('span', {}, `Table ${a.tableId}`), liveSub))),
        prizeRow(),
      );
      foot.replaceChildren(
        h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick: () => { giveUpChallenge(state); render(); } }, 'GIVE UP'),
        onGoTable ? h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => { close(); onGoTable(a.tableId); } }, 'GO TO TABLE') : closeBtn(),
      );
    } else {
      title.textContent = 'JOB BOARD';
      liveSub = h('em', {}, mmss(state.pit.cooldownUntil - Date.now()));
      body.replaceChildren(
        cork(h('div', { class: 'fx-pit__note is-wide is-break' },
          staffPortrait('pit'),
          h('b', {}, 'NEXT JOBS IN'),
          liveSub,
          h('small', {}, h('span', {}, `${state.pit.completed} done`), h('span', {}, `${state.pit.failed} missed`)))),
        prizeRow(),
      );
      foot.replaceChildren(closeBtn());
    }
  }
  render();
  let lastMode = pitMode(state);
  // Keep the clock and progress live; switch view when the state changes.
  timer = window.setInterval(() => {
    if (closed) return;
    const m = pitMode(state);
    if (m !== lastMode) { lastMode = m; render(); } else tick();
  }, 500);

  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey);
  requestAnimationFrame(() => backdrop.querySelector<HTMLElement>('button')?.focus());
  return backdrop;
}
