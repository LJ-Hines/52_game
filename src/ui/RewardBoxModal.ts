/**
 * RewardBoxModal — open the Pit Boss's reward boxes, case-opening style:
 * a long strip of Lucky Charms (and the odd JACKPOT tile) races past a
 * centre marker, slows down and lands on what you won (rolled up front
 * with openBox()). Landing on the jackpot pays the whole meter out. Click while
 * it spins to skip to the end. Then OPEN NEXT, or go to Manage to put the
 * charm on a table.
 */
import type { GameState } from '../game/state';
import { BOX, openBox, rollPrize, prizeOdds } from '../game/challenges';
import { RARITIES, RARITY_ORDER, charmColor, charmLabel, charmName, charmPct, charmText, rollTarget, type CharmKind, type LuckyCharm } from '../game/luckyCharms';
import { charmArt } from './art/charmArt';
import { showJackpotCelebration } from './RoyalFlushCelebration';
import { cueNow, spinTicks } from '../game/gameAudio';
import { formatMoney } from '../utils/format';
import { h } from '../utils/dom';
import { boxTag } from './tagBox';

interface Deps {
  state: GameState;
  /** Go to the charm just won, on the Manage tab. */
  onManage?: (charm: LuckyCharm) => void;
  onClose?: () => void;
}

const ITEM_W = 118; // px incl. gap (matches .fx-case__item width + gap)
const WIN_INDEX = 46;
const STRIP_LEN = 54;
const SPIN_MS = 5200;
/** The spin's easing, as control points (CSS cubic-bezier). */
const SPIN_EASE = [0.06, 0.62, 0.1, 1] as const;
/** Fastest the ticks go: any quicker is a buzz. */
const MIN_TICK_S = 0.05;

/** When each tile's edge passes the marker, in seconds from the start. */
function tickTimes(): number[] {
  const [x1, y1, x2, y2] = SPIN_EASE;
  const at = (a: number, b: number, u: number): number => 3 * a * u * (1 - u) ** 2 + 3 * b * u * u * (1 - u) + u ** 3;
  const out: number[] = [];
  let tile = 0;
  for (let u = 0; u <= 1; u += 0.001) {
    const n = Math.floor(at(y1, y2, u) * WIN_INDEX);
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
    stage, result, foot,
  );
  backdrop.appendChild(card);

  let closed = false;
  let spinning: Animation | null = null;
  let finish: (() => void) | null = null;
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
  const item = (r: CharmKind | 'jackpot', win = false, amount?: number): HTMLElement => {
    if (r === 'jackpot') {
      return h('div', { class: `fx-case__item fx-tagbox is-jackpot${win ? ' is-win' : ''}`, style: { '--rc': JP_COLOR } },
        boxTag('JACKPOT'),
        h('span', { class: 'fx-case__glyph', aria: { hidden: 'true' } }, '$'),
        h('b', {}, formatMoney(amount ?? state.pit.jackpot)),
      );
    }
    const d = RARITIES[r.rarity];
    return h('div', { class: `fx-case__item fx-tagbox is-${r.rarity}${win ? ' is-win' : ''}`, style: { '--rc': d.color, '--hc': charmColor(r.target) } },
      boxTag(d.label.toUpperCase()),
      charmArt(r.target),
      h('b', {}, charmLabel(r.target)),
      h('small', {}, charmPct(r)),
    );
  };

  /** The closed box, waiting to be opened. */
  function showBox(): void {
    const n = state.pit.boxes;
    if (n <= 0) { showEmpty(); return; }
    title.textContent = `REWARD BOX${n > 1 ? ` · ${n} TO OPEN` : ''}`;
    card.style.setProperty('--tier', BOX.color);
    const odds = prizeOdds();
    stage.replaceChildren(
      h('div', { class: 'fx-case__box' },
        h('i', { class: 'fx-boxicon fx-boxicon--big is-gold', aria: { hidden: 'true' } }),
      ),
      h('div', { class: 'fx-case__odds fx-tagbox' },
        boxTag('ODDS'),
        h('span', { class: 'is-jp', style: { '--rc': JP_COLOR } }, h('i', {}), `JACKPOT ${formatMoney(state.pit.jackpot)} · ${Math.round(odds.jackpot * 100)}%`),
        ...RARITY_ORDER.map((r) => h('span', { style: { '--rc': RARITIES[r].color } }, h('i', {}), `${RARITIES[r].label} ${Math.round(odds[r] * 100)}%`)),
      ),
    );
    result.replaceChildren(h('p', {}, 'Inside: a Lucky Charm that makes one hand or one suit pay more on a table, or the JACKPOT.'));
    const open = h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => spin() }, 'OPEN BOX') as HTMLButtonElement;
    foot.replaceChildren(h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick: () => close() }, 'LATER'), open);
    requestAnimationFrame(() => open.focus());
  }

  function showEmpty(): void {
    title.textContent = 'REWARD BOXES';
    stage.replaceChildren(h('p', { class: 'fx-case__empty' }, 'No boxes to open. Beat a Pit Boss challenge to win one.'));
    result.replaceChildren();
    foot.replaceChildren(h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => close() }, 'CLOSE'));
  }

  function spin(): void {
    const jpBefore = state.pit.jackpot;
    const res = openBox(state);
    if (!res) { showEmpty(); return; }
    title.textContent = 'OPENING REWARD BOX…';
    const items: HTMLElement[] = [];
    for (let i = 0; i < STRIP_LEN; i++) {
      if (i === WIN_INDEX) items.push(res.kind === 'jackpot' ? item('jackpot', true, res.amount) : item(res.charm, true));
      else {
        // Near misses: a jackpot tile often sits right next to the winner.
        const near = (i === WIN_INDEX - 1 || i === WIN_INDEX + 1) && res.kind !== 'jackpot' && Math.random() < 0.35;
        const pz = near ? 'jackpot' : rollPrize();
        items.push(pz === 'jackpot' ? item(pz, false, jpBefore) : item({ rarity: pz, target: rollTarget() }));
      }
    }
    const strip = h('div', { class: 'fx-case__strip' }, ...items);
    const viewEl = h('div', { class: 'fx-case__view' }, strip);
    const windowEl = h('div', { class: 'fx-case__window' }, viewEl, h('span', { class: 'fx-case__marker', aria: { hidden: 'true' } }));
    stage.replaceChildren(windowEl);
    result.replaceChildren(h('p', { class: 'fx-case__hint' }, 'Click to skip'));
    foot.replaceChildren();
    // Land the winner under the marker, a little off-centre so it feels real.
    requestAnimationFrame(() => {
      const view = viewEl.clientWidth;
      const jitter = (Math.random() - 0.5) * (ITEM_W * 0.6);
      const endX = -(WIN_INDEX * ITEM_W + ITEM_W / 2 - view / 2 + jitter);
      const done = (): void => {
        if (!spinning && finish === null) return;
        spinning = null;
        stopTicks();
        strip.style.transform = `translateX(${endX}px)`;
        finish = null;
        reveal(res, items[WIN_INDEX]!);
      };
      finish = done;
      if (reduced) { done(); return; }
      spinning = strip.animate(
        [{ transform: 'translateX(0px)' }, { transform: `translateX(${endX}px)` }],
        { duration: SPIN_MS, easing: `cubic-bezier(${SPIN_EASE.join(',')})`, fill: 'forwards' },
      );
      stopTicks = spinTicks(tickTimes());
      spinning.onfinish = done;
      windowEl.addEventListener('click', () => { if (spinning) { spinning.finish(); } }, { once: true });
    });
  }

  function reveal(res: NonNullable<ReturnType<typeof openBox>>, el: HTMLElement): void {
    el.classList.add('is-landed');
    if (res.kind === 'jackpot') {
      card.style.setProperty('--tier', JP_COLOR);
      title.textContent = 'JACKPOT!';
      result.replaceChildren(
        h('div', { class: 'fx-case__won fx-tagbox is-jackpot', style: { '--rc': JP_COLOR } },
          boxTag('THE JACKPOT'),
          h('span', { class: 'fx-case__glyph', aria: { hidden: 'true' } }, '$'),
          h('div', {},
            h('b', {}, '+' + formatMoney(res.amount)),
            h('span', {}, 'Paid straight into your cash. The meter starts again from zero.'),
          ),
        ),
      );
      state.events.emit('toast', { message: `💰 JACKPOT! +${formatMoney(res.amount)}`, variant: 'success' });
      showJackpotCelebration(res.amount);
    } else {
      const charm: LuckyCharm = res.charm;
      const d = RARITIES[charm.rarity];
      cueNow(RARITY_ORDER.indexOf(charm.rarity) >= 2 ? 'charmBig' : 'charm');
      card.style.setProperty('--tier', d.color);
      title.textContent = `${d.label.toUpperCase()}!`;
      result.replaceChildren(
        h('div', { class: `fx-case__won fx-tagbox is-${charm.rarity}`, style: { '--rc': d.color, '--hc': charmColor(charm.target) } },
          boxTag(`${d.label.toUpperCase()} LUCKY CHARM`),
          charmArt(charm.target),
          h('div', {},
            h('b', {}, charmName(charm)),
            h('span', {}, `${charmText(charm)} on the table you put it on`),
          ),
        ),
      );
      state.events.emit('toast', { message: `♣ ${d.label.toUpperCase()} · ${charmText(charm)}. Put it on a table in MANAGE`, variant: 'success' });
    }
    const btns: HTMLElement[] = [];
    if (onManage && res.kind === 'charm') {
      const { charm } = res;
      btns.push(h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick: () => { close(); onManage(charm); } }, 'PUT ON A TABLE'));
    }
    if (state.pit.boxes > 0) btns.push(h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => showBox() }, `OPEN NEXT (${state.pit.boxes})`));
    else btns.push(h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => close() }, 'NICE!'));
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
