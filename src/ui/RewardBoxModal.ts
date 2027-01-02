/**
 * RewardBoxModal — open the Pit Boss's reward boxes on a slot reel: Lucky
 * Charms (and the odd JACKPOT) roll down past a gold line, one a row, slow
 * down and stop on what you won (rolled up front with openBox()). Landing on
 * the jackpot pays the whole meter out. SKIP, or a press on the reel, goes
 * straight to the end. Then OPEN NEXT, or go to Manage to put the charm on a
 * table. Look: styles/reward-reel.css. The window keeps its size throughout.
 */
import type { GameState } from '../game/state';
import { openBox, rollPrize, prizeOdds } from '../game/challenges';
import { RARITIES, RARITY_ORDER, charmLabel, charmName, charmPct, charmText, rollTarget, type CharmKind, type LuckyCharm } from '../game/luckyCharms';
import { charmArt } from './art/charmArt';
import { showJackpotCelebration } from './RoyalFlushCelebration';
import { cueNow, spinTicks } from '../game/gameAudio';
import { formatMoney } from '../utils/format';
import { h } from '../utils/dom';

interface Deps {
  state: GameState;
  /** Go to the charm just won, on the Manage tab. */
  onManage?: (charm: LuckyCharm) => void;
  onClose?: () => void;
}

const ROW_H = 66; // px incl. gap (matches .fx-prizes__row height + gap)
/** Rows that roll past the line before it stops. */
const ROLLS = 46;
const WIN_INDEX = 4;
/** A few spare rows either end fill the window. */
const ROWS = WIN_INDEX + ROLLS + 4;
/** Presses meant for SKIP don't reach the buttons that replace it. */
const ARM_MS = 400;
const SPIN_MS = 5200;
/** The spin's easing, as control points (CSS cubic-bezier). */
const SPIN_EASE = [0.06, 0.62, 0.1, 1] as const;
/** Fastest the ticks go: any quicker is a buzz. */
const MIN_TICK_S = 0.05;

/** When each row passes the line, in seconds from the start. */
function tickTimes(): number[] {
  const [x1, y1, x2, y2] = SPIN_EASE;
  const at = (a: number, b: number, u: number): number => 3 * a * u * (1 - u) ** 2 + 3 * b * u * u * (1 - u) + u ** 3;
  const out: number[] = [];
  let tile = 0;
  for (let u = 0; u <= 1; u += 0.001) {
    const n = Math.floor(at(y1, y2, u) * ROLLS);
    const t = at(x1, x2, u) * (SPIN_MS / 1000);
    if (n === tile || t - (out[out.length - 1] ?? -1) < MIN_TICK_S) continue;
    tile = n;
    out.push(t);
  }
  return out;
}

export function RewardBoxModal({ state, onManage, onClose }: Deps): HTMLElement {
  const previousFocus = document.activeElement as HTMLElement | null;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const backdrop = h('div', { class: 'fx-modal fx-case' });
  const title = h('h2', { id: 'fx-case-title' }, 'REWARD BOX');
  const stage = h('div', { class: 'fx-case__stage' });
  const result = h('div', { class: 'fx-case__result', aria: { live: 'polite' } });
  const foot = h('div', { class: 'fx-hire__foot' });
  const card = h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: 'fx-case-title' } },
    h('div', { class: 'fx-modal__bar' }, h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '▣'), title),
    h('div', { class: 'fx-pit__awning', aria: { hidden: 'true' } }),
    stage, result, foot,
  );
  backdrop.appendChild(card);

  let closed = false;
  let spinning: Animation | null = null;
  let stopTicks = (): void => {};
  function close(): void {
    if (closed || spinning) return;
    closed = true;
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    previousFocus?.focus?.();
    onClose?.();
  }

  const JP_COLOR = '#ffd23a';
  const item = (r: CharmKind | 'jackpot', amount?: number): HTMLElement => {
    if (r === 'jackpot') {
      return h('div', { class: 'fx-prizes__row', style: { '--rc': JP_COLOR } },
        h('span', { class: 'fx-prizes__jp', aria: { hidden: 'true' } }, '$'),
        h('span', {}, h('b', {}, 'JACKPOT'), 'Full pot'),
        h('em', {}, formatMoney(amount ?? state.pit.jackpot)),
      );
    }
    const d = RARITIES[r.rarity];
    return h('div', { class: 'fx-prizes__row', style: { '--rc': d.color } },
      charmArt(r.target),
      h('span', {}, h('b', {}, d.label.toUpperCase()), charmLabel(r.target)),
      h('em', {}, charmPct(r)),
    );
  };
  /** The machine: bulbs round a dark window. */
  const machine = (...kids: HTMLElement[]): HTMLElement =>
    h('div', { class: 'fx-prizes' }, h('div', { class: 'fx-prizes__view' }, ...kids));
  const won = (color: string, art: HTMLElement, tag: string, text: string): HTMLElement =>
    h('div', { class: 'fx-prizes__won', style: { '--rc': color } }, art, h('span', {}, h('b', {}, tag), text));
  const oddsRow = (): HTMLElement => {
    const odds = prizeOdds();
    const one = (color: string, name: string, p: number): HTMLElement =>
      h('span', { style: { '--rc': color } }, h('i', {}), `${name} ${Math.round(p * 100)}%`);
    return h('div', { class: 'fx-prizes__odds' },
      one(JP_COLOR, 'Jackpot', odds.jackpot),
      ...RARITY_ORDER.map((r) => one(RARITIES[r].color, RARITIES[r].label, odds[r])));
  };

  /** The closed box, waiting to be opened. */
  function showBox(): void {
    const n = state.pit.boxes;
    if (n <= 0) { showEmpty(); return; }
    title.textContent = `REWARD BOX${n > 1 ? ` (${n})` : ''}`;
    stage.replaceChildren(machine(h('div', { class: 'fx-prizes__box' },
      h('i', { class: 'fx-boxicon fx-boxicon--big is-gold', aria: { hidden: 'true' } }),
      h('p', {}, 'A Lucky Charm that makes one hand or suit pay more, or the ', h('b', {}, `${formatMoney(state.pit.jackpot)} jackpot`)),
    )));
    result.replaceChildren(oddsRow());
    const open = h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => spin() }, 'OPEN BOX') as HTMLButtonElement;
    foot.replaceChildren(h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick: () => close() }, 'LATER'), open);
    requestAnimationFrame(() => open.focus());
  }

  function showEmpty(): void {
    title.textContent = 'REWARD BOXES';
    stage.replaceChildren(h('p', { class: 'fx-case__empty' }, 'No boxes to open. Finish a Pit Boss Job to win one.'));
    result.replaceChildren();
    foot.replaceChildren(h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => close() }, 'CLOSE'));
  }

  function spin(): void {
    const jpBefore = state.pit.jackpot;
    const res = openBox(state);
    if (!res) { showEmpty(); return; }
    title.textContent = 'OPENING…';
    const items: HTMLElement[] = [];
    for (let i = 0; i < ROWS; i++) {
      if (i === WIN_INDEX) items.push(res.kind === 'jackpot' ? item('jackpot', res.amount) : item(res.charm));
      else {
        // Near misses: the jackpot often sits right next to the winner.
        const near = (i === WIN_INDEX - 1 || i === WIN_INDEX + 1) && res.kind !== 'jackpot' && Math.random() < 0.35;
        const pz = near ? 'jackpot' : rollPrize();
        items.push(pz === 'jackpot' ? item(pz, jpBefore) : item({ rarity: pz, target: rollTarget() }));
      }
    }
    const strip = h('div', { class: 'fx-prizes__strip' }, ...items);
    const reel = machine(strip, h('div', { class: 'fx-prizes__line', aria: { hidden: 'true' } }));
    stage.replaceChildren(reel);
    result.replaceChildren(oddsRow());
    const skip = (): void => { spinning?.finish(); };
    const skipBtn = h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick: skip }, 'SKIP');
    foot.replaceChildren(skipBtn);
    skipBtn.focus({ preventScroll: true });
    // Rows roll down: it starts far up the strip and ends with the winner on the line.
    const at = (i: number): string => `translateY(${-i * ROW_H}px)`;
    const done = (): void => {
      spinning = null;
      stopTicks();
      strip.style.transform = at(WIN_INDEX);
      reveal(res, items[WIN_INDEX]!);
    };
    if (reduced) { done(); return; }
    spinning = strip.animate(
      [{ transform: at(WIN_INDEX + ROLLS) }, { transform: at(WIN_INDEX) }],
      { duration: SPIN_MS, easing: `cubic-bezier(${SPIN_EASE.join(',')})`, fill: 'forwards' },
    );
    stopTicks = spinTicks(tickTimes());
    spinning.onfinish = done;
    reel.addEventListener('click', skip);
  }

  function reveal(res: NonNullable<ReturnType<typeof openBox>>, el: HTMLElement): void {
    el.classList.add('is-landed');
    if (res.kind === 'jackpot') {
      title.textContent = 'JACKPOT!';
      result.replaceChildren(won(JP_COLOR, h('span', { class: 'fx-prizes__jp', aria: { hidden: 'true' } }, '$'),
        `+${formatMoney(res.amount)}`, 'Paid into your cash. The pot starts again from zero.'));
      state.events.emit('toast', { message: `💰 JACKPOT! +${formatMoney(res.amount)}`, variant: 'success' });
      showJackpotCelebration(res.amount);
    } else {
      const charm: LuckyCharm = res.charm;
      const d = RARITIES[charm.rarity];
      cueNow(RARITY_ORDER.indexOf(charm.rarity) >= 2 ? 'charmBig' : 'charm');
      title.textContent = `${d.label.toUpperCase()}!`;
      result.replaceChildren(won(d.color, charmArt(charm.target), charmName(charm).toUpperCase(), `${charmText(charm)} on the table you put it on`));
      state.events.emit('toast', { message: `♣ ${d.label.toUpperCase()} · ${charmText(charm)}. Put it on a table in MANAGE`, variant: 'success' });
    }
    const landed = performance.now();
    const then = (fn: () => void) => (): void => { if (performance.now() - landed >= ARM_MS) fn(); };
    const btns: HTMLElement[] = [];
    if (onManage && res.kind === 'charm') {
      const { charm } = res;
      btns.push(h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick: then(() => { close(); onManage(charm); }) }, 'PUT ON A TABLE'));
    }
    if (state.pit.boxes > 0) btns.push(h('button', { class: 'fx-hire__yes', type: 'button', onClick: then(showBox) }, `OPEN NEXT (${state.pit.boxes})`));
    else btns.push(h('button', { class: 'fx-hire__yes', type: 'button', onClick: then(close) }, 'NICE!'));
    foot.replaceChildren(...btns);
    requestAnimationFrame(() => (btns[btns.length - 1] as HTMLElement).focus());
  }

  showBox();
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (spinning) spinning.finish(); else close(); }
    else if (e.code === 'Space') e.stopPropagation();
  };
  window.addEventListener('keydown', onKey);
  return backdrop;
}
