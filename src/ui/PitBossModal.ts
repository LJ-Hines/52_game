/**
 * PitBossModal — click the Pit Boss on the floor.
 *
 *   No challenge running  → three cards (same difficulty, same reward
 *                           box), each a challenge on one of your tables;
 *                           pick one, he walks over, and you're
 *                           taken to that table as the clock starts.
 *   Challenge running     → its goal, progress, time left; GO TO TABLE or
 *                           GIVE UP.
 *   Cooling down          → when the next one is ready.
 * Unopened reward boxes show at the bottom with an OPEN button.
 */
import type { GameState } from '../game/state';
import {
  CHALLENGES, BOX, pitMode, currentOffer, startChallenge, giveUpChallenge,
  fmtGoal, goalText, type ChallengeOffer,
} from '../game/challenges';
import { h } from '../utils/dom';
import { boxTag, tagBox } from './tagBox';

interface Deps {
  state: GameState;
  onGoTable?: (tableId: number) => void;
  /** A job was picked, and the window has closed. */
  onPicked?: () => void;
  onOpenBox?: () => void;
  onClose?: () => void;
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

  function boxesRow(): HTMLElement | null {
    const n = state.pit.boxes;
    if (!n || !onOpenBox) return null;
    return h('div', { class: 'fx-pit__boxes fx-tagbox' },
      boxTag('REWARD BOXES'),
      h('span', {}, `${n} to open`),
      h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => { close(); onOpenBox(); } }, 'OPEN'),
    );
  }

  /** The jackpot, and the odds of a box paying it. */
  function jackpotRow(): HTMLElement {
    return h('div', { class: 'fx-pit__jp fx-tagbox fx-tagbox--gold' },
      boxTag('JACKPOT'),
      h('b', {}, '$' + Math.floor(state.pit.jackpot).toLocaleString('en-US')),
      h('span', {}, `${Math.round(BOX.jackpotChance * 100)}% chance in every reward box`),
    );
  }
  function card(o: ChallengeOffer, i: number): HTMLElement {
    const def = CHALLENGES[o.defId];
    return h('button', {
      class: 'fx-pit__card fx-tagbox', type: 'button',
      style: { '--tier': BOX.color },
      onClick: () => {
        if (startChallenge(state, i)) {
          close();
          onPicked?.();
        }
      },
    },
      boxTag(def.name.toUpperCase()),
      h('span', { class: 'fx-pit__icon', aria: { hidden: 'true' } }, def.icon),
      h('span', { class: 'fx-pit__table' }, `TABLE ${o.tableId}`),
      h('span', { class: 'fx-pit__goal' }, goalText(o)),
      h('span', { class: 'fx-pit__time' }, `in ${mmss(o.durationMs)}`),
      h('span', { class: 'fx-pit__prize' }, h('i', { class: 'fx-boxicon is-gold', aria: { hidden: 'true' } }), 'REWARD BOX'),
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
      liveSub.textContent = `${mmss(a.endsAt - Date.now())} LEFT · TABLE ${a.tableId}`;
    } else if (!a && liveSub) {
      liveSub.textContent = `Next job in ${mmss(state.pit.cooldownUntil - Date.now())}`;
    }
  }
  function render(): void {
    liveNum = liveBar = liveSub = null;
    const mode = pitMode(state);
    if (mode === 'offer') {
      title.textContent = 'PICK A JOB';
      const offer = currentOffer(state);
      body.replaceChildren(
        h('p', { class: 'fx-pit__quote' }, '"Pick one, boss. I\'ll take you to its table and start the clock."'),
        h('div', { class: 'fx-pit__cards' }, ...offer.map(card)),
        jackpotRow(),
        boxesRow() ?? '',
      );
      foot.replaceChildren(closeBtn('MAYBE LATER'));
    } else if (mode === 'active') {
      const a = state.pit.active!;
      const def = CHALLENGES[a.defId];
      title.textContent = `PIT BOSS · ${def.name.toUpperCase()}`;
      const frac = Math.max(0, Math.min(1, a.progress / a.target));
      liveNum = h('b', {}, `${fmtGoal(a, a.progress)} / ${fmtGoal(a)}`);
      liveBar = h('i', { style: { transform: `scaleX(${frac.toFixed(3)})` } });
      liveSub = h('small', {}, `${mmss(a.endsAt - Date.now())} LEFT · TABLE ${a.tableId}`);
      body.replaceChildren(
        h('p', { class: 'fx-pit__quote' }, `"I'm at Table ${a.tableId}. ${goalText(a)} and the reward box is yours."`),
        h('div', { class: 'fx-pit__live fx-tagbox', style: { '--tier': BOX.color } },
          boxTag(def.name.toUpperCase()),
          h('span', { class: 'fx-pit__icon', aria: { hidden: 'true' } }, def.icon),
          h('div', {},
            liveNum,
            h('span', { class: 'fx-pit__bar' }, liveBar),
            liveSub,
          ),
        ),
        jackpotRow(),
        boxesRow() ?? '',
      );
      foot.replaceChildren(
        h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick: () => { giveUpChallenge(state); render(); } }, 'GIVE UP'),
        onGoTable ? h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => { close(); onGoTable(a.tableId); } }, `GO TO TABLE ${a.tableId}`) : closeBtn(),
      );
    } else {
      title.textContent = 'PIT BOSS · ON A BREAK';
      body.replaceChildren(
        h('p', { class: 'fx-pit__quote' }, '"Give me a minute to set up the next one, boss."'),
        tagBox('PIT BOSS JOBS', 'mint',
          (liveSub = h('p', { class: 'fx-pit__next' }, `Next job in ${mmss(state.pit.cooldownUntil - Date.now())}`)),
          h('p', { class: 'fx-pit__stats' }, `Done: ${state.pit.completed} · missed: ${state.pit.failed}`),
        ),
        jackpotRow(),
        boxesRow() ?? '',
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
