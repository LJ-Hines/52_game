/**
 * RewardBoxModal — open the Pit Boss's reward boxes, case-opening style:
 * a long strip of Lucky Charms (and the odd JACKPOT tile) races past a
 * centre marker, slows down and lands on what you won (rolled up front
 * with openBox()). Landing on the jackpot pays the whole meter out. Click while
 * it spins to skip to the end. Then OPEN NEXT, or go to Manage to put the
 * charm on a table.
 */
import type { GameState } from '../game/state';
import { BOX, RARITIES, RARITY_ORDER, openBox, rollPrize, prizeOdds, type LuckyCharm, type Prize } from '../game/challenges';
import { showJackpotCelebration } from './RoyalFlushCelebration';
import { formatMoney } from '../utils/format';
import { h } from '../utils/dom';
import { boxTag } from './tagBox';

interface Deps {
  state: GameState;
  /** Go to the Manage tab (charms). */
  onManage?: () => void;
  onClose?: () => void;
}

const ITEM_W = 118; // px incl. gap (matches .fx-case__item width + gap)
const WIN_INDEX = 46;
const STRIP_LEN = 54;
const SPIN_MS = 5200;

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
  function close(): void {
    if (closed || spinning) return;
    closed = true;
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    previousFocus?.focus?.();
    onClose?.();
  }

  const JP_COLOR = '#ffd23a';
  const item = (r: Prize, win = false, amount?: number): HTMLElement => {
    if (r === 'jackpot') {
      return h('div', { class: `fx-case__item fx-tagbox is-jackpot${win ? ' is-win' : ''}`, style: { '--rc': JP_COLOR } },
        boxTag('JACKPOT'),
        h('span', { class: 'fx-case__glyph', aria: { hidden: 'true' } }, '$'),
        h('b', {}, formatMoney(amount ?? state.pit.jackpot)),
      );
    }
    const d = RARITIES[r];
    return h('div', { class: `fx-case__item fx-tagbox is-${r}${win ? ' is-win' : ''}`, style: { '--rc': d.color } },
      boxTag(d.label.toUpperCase()),
      h('span', { class: 'fx-case__glyph', aria: { hidden: 'true' } }, d.icon),
      h('b', {}, d.name),
      h('small', {}, `+${Math.round(d.bonus * 100)}%`),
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
    result.replaceChildren(h('p', {}, 'Inside: a Lucky Charm (+2% to +10% on a table\'s payouts), or the JACKPOT.'));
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
      if (i === WIN_INDEX) items.push(res.kind === 'jackpot' ? item('jackpot', true, res.amount) : item(res.charm.rarity, true));
      else {
        // Near misses: a jackpot tile often sits right next to the winner.
        const near = (i === WIN_INDEX - 1 || i === WIN_INDEX + 1) && res.kind !== 'jackpot' && Math.random() < 0.35;
        const pz: Prize = near ? 'jackpot' : rollPrize();
        items.push(item(pz, false, pz === 'jackpot' ? jpBefore : undefined));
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
        strip.style.transform = `translateX(${endX}px)`;
        finish = null;
        reveal(res, items[WIN_INDEX]!);
      };
      finish = done;
      if (reduced) { done(); return; }
      spinning = strip.animate(
        [{ transform: 'translateX(0px)' }, { transform: `translateX(${endX}px)` }],
        { duration: SPIN_MS, easing: 'cubic-bezier(.06,.62,.1,1)', fill: 'forwards' },
      );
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
      card.style.setProperty('--tier', d.color);
      title.textContent = `${d.label.toUpperCase()}!`;
      result.replaceChildren(
        h('div', { class: `fx-case__won fx-tagbox is-${charm.rarity}`, style: { '--rc': d.color } },
          boxTag(`${d.label.toUpperCase()} LUCKY CHARM`),
          h('span', { class: 'fx-case__glyph', aria: { hidden: 'true' } }, d.icon),
          h('div', {},
            h('b', {}, d.name),
            h('span', {}, `+${Math.round(d.bonus * 100)}% payouts on the table you put it on`),
          ),
        ),
      );
      state.events.emit('toast', { message: `${d.icon} ${d.label.toUpperCase()} · ${d.name} (+${Math.round(d.bonus * 100)}%) — put it on a table in MANAGE`, variant: 'success' });
    }
    const btns: HTMLElement[] = [];
    if (onManage && res.kind === 'charm') btns.push(h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick: () => { close(); onManage(); } }, 'PUT ON A TABLE'));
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
