/**
 * OfferChip: what visitors' deals are doing, just above the shuffle chain.
 *
 *   ┌ THE SHUFFLER ──────┐  ┌ FORTUNE TELLER ────┐  ┌ THE INVESTOR ─┐
 *   │ +100%  42S · +$12K │  │ FLUSHES ×5  1:12 … │  │ $20K  3:41    │
 *   └────────────────────┘  └────────────────────┘  └───────────────┘
 *
 * When a bonus ends, its box says what it earned for a few seconds.
 */
import type { GameState } from '../game/state';
import { FORTUNE, INVESTOR, type OfferResult } from '../game/offers';
import { gameAudio } from '../game/gameAudio';
import { formatMoney, formatShort } from '../utils/format';
import { h } from '../utils/dom';
import { boxTag, tagBoxClass, type TagTone } from './tagBox';

const RESULT_MS = 6_000;

interface Box {
  el: HTMLElement;
  show(main: string, sub: string, left: number, tone?: '' | 'win' | 'lose'): void;
}
function box(tag: string, tone: TagTone): Box {
  const main = h('b', { class: 'fx-offer__main' });
  const sub = h('span', { class: 'fx-offer__sub' });
  const fill = h('i', {});
  const el = h('div', { class: `fx-offer ${tagBoxClass(tone)}`, hidden: true },
    boxTag(tag), main, sub, h('span', { class: 'fx-offer__bar', aria: { hidden: 'true' } }, fill));
  return {
    el,
    show(m, s, left, how = '') {
      el.hidden = false;
      if (main.textContent !== m) main.textContent = m;
      if (sub.textContent !== s) sub.textContent = s;
      fill.style.transform = `scaleX(${Math.max(0, Math.min(1, left)).toFixed(3)})`;
      el.classList.toggle('is-win', how === 'win');
      el.classList.toggle('is-lose', how === 'lose');
    },
  };
}

export function OfferChip(state: GameState): { el: HTMLElement; timed: HTMLElement; destroy: () => void } {
  const boxes = { boost: box('THE SHUFFLER', 'brass'), fortune: box('FORTUNE TELLER', 'plum') };
  const invest = box('THE INVESTOR', 'green');
  /** The bonuses to shuffle for: phones pin these above the SHUFFLE bar. */
  const timed = h('div', { class: 'fx-offers__timed' }, boxes.fortune.el, boxes.boost.el);
  const el = h('div', { class: 'fx-offers' }, invest.el, timed);
  const ended: Record<OfferResult['kind'], { r: OfferResult; at: number } | null> = { boost: null, fortune: null };
  const clock = (ms: number): string => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return s < 60 ? `${s}S` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  function paint(): void {
    const now = Date.now();
    for (const kind of ['boost', 'fortune'] as const) {
      const o = state.offers[kind];
      const was = ended[kind];
      if (o && o.until > now) {
        const card = kind === 'fortune' ? FORTUNE.cards[state.offers.fortune!.card]! : null;
        const what = card ? `${card.plural.toUpperCase()} ×${state.offers.fortune!.mult}` : `+${Math.round(state.offers.boost!.bonus * 100)}%`;
        boxes[kind].show(what, `${clock(o.until - now)} · +$${formatShort(o.extra)}`, (o.until - now) / (o.until - o.startedAt));
      } else if (was && now - was.at < RESULT_MS) {
        const { fee, extra } = was.r;
        boxes[kind].show(`+${formatMoney(extra)} EXTRA`, `YOU PAID ${formatMoney(fee)}`, 0, extra >= fee ? 'win' : 'lose');
      } else if (!boxes[kind].el.hidden) boxes[kind].el.hidden = true;
    }
    // Once he's back, the "IS HERE" sign takes over.
    const v = state.offers.invest;
    if (v && v.backAt > now) invest.show(`$${formatShort(v.paid)} OUT`, `BACK IN ${clock(v.backAt - now)}`, 1 - (v.backAt - now) / INVESTOR.awayMs);
    else if (!invest.el.hidden) invest.el.hidden = true;
  }

  const offs = [
    state.events.on('offerDone', (r) => {
      ended[r.kind] = { r, at: Date.now() };
      if (r.extra >= r.fee) gameAudio.coinWin(); else gameAudio.coinLose();
      paint();
    }),
    state.events.on('shuffleBatch', paint),
  ];
  const timer = window.setInterval(paint, 200);
  paint();
  return { el, timed, destroy: () => { for (const f of offs) f(); window.clearInterval(timer); } };
}
