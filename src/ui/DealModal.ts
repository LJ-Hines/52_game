/**
 * DealModal — The Shuffler and Cash Prize visitors.
 *
 *   The Shuffler  pay 25% of your cash → your shuffle chain jumps to 500
 *                 (the chain multiplier hits its cap). Keep shuffling within
 *                 the chain timer to hold it.
 *   Cash Prize    pay 25% of your cash → spin the prize wheel; the slice it
 *                 lands on pays back a multiple of what you paid.
 *
 * Same rules as the High Roller: nothing is taken until you commit;
 * MAYBE LATER / Esc keeps him waiting, NOT TONIGHT sends him away.
 */
import type { GameState } from '../game/state';
import {
  SHUFFLER, PRIZE, GAMBLE, feeFor, placeStake, payWager, spinPrizeWheel,
  engageVisitor, releaseVisitor, dismissVisitor,
} from '../game/visitors';
import { setBoughtChain, computeMultiplier, effectiveComboCap } from '../game/combo';
import { computeAngelEffects } from '../game/angelPrestige';
import { gameAudio } from '../game/gameAudio';
import { formatMoney, formatShort } from '../utils/format';
import { h } from '../utils/dom';
import { boxTag } from './tagBox';

interface Deps {
  state: GameState;
  kind: 'shuffler' | 'prize';
  onClose?: () => void;
}

/** Slice colours, matched to PRIZE.wheel order (the ×5 slice is gold). */
const SLICE_COLORS = ['#7e2a32', '#1d5a4a', '#2c2430', '#1f4c70', '#7e2a32', '#c9a14a', '#2c2430', '#1d5a4a'];

export function DealModal({ state, kind, onClose }: Deps): HTMLElement {
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  engageVisitor(state);
  const previousFocus = document.activeElement as HTMLElement | null;
  const body = h('div', { class: 'fx-gamble__body' });
  const titleId = `fx-deal-${kind}`;
  const backdrop = h('div', { class: `fx-modal fx-gamble fx-deal fx-deal--${kind}` },
    h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: titleId } },
      h('div', { class: 'fx-modal__bar' },
        h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, kind === 'shuffler' ? '⚡' : '✦'),
        h('h2', { id: titleId }, kind === 'shuffler' ? 'THE SHUFFLER' : 'CASH PRIZE'),
      ),
      body,
    ),
  );

  let mode: 'open' | 'playing' | 'done' = 'open';
  let paidChain = false;
  let closed = false;
  function close(): void {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    // The chain's grace period starts once you're back at the tables.
    if (paidChain) setBoughtChain(state.combo, state.combo.count, SHUFFLER.graceMs);
    if (paidChain) state.events.emit('comboChange', { count: state.combo.count, multiplier: currentMult() });
    if (mode === 'open') releaseVisitor(state);
    else dismissVisitor(state);
    previousFocus?.focus?.();
    onClose?.();
  }
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop && mode !== 'playing') close(); });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && mode !== 'playing') { e.preventDefault(); e.stopPropagation(); close(); }
  };
  window.addEventListener('keydown', onKey);

  const btn = (label: string, onClick: () => void, cls = 'fx-gamble__btn'): HTMLButtonElement =>
    h('button', { class: cls, type: 'button', onClick }, label) as HTMLButtonElement;
  const focusFirst = (): void => {
    requestAnimationFrame(() => body.querySelector<HTMLElement>('button:not([disabled])')?.focus());
  };
  const cap = (): number => effectiveComboCap(
    computeAngelEffects(state.angel.levels, state.angel.angelsLifetime).comboCap,
    state.achievementTiers['combo_chainer'] ?? 0,
  );
  const currentMult = (): number => computeMultiplier(state.combo.count, cap());

  const foot = (): HTMLElement => h('div', { class: 'fx-gamble__foot' },
    btn('MAYBE LATER', () => close(), 'fx-modal__cancel fx-gamble__alt'),
    btn('NOT TONIGHT', () => { mode = 'done'; close(); }, 'fx-modal__cancel'),
  );
  const doneRow = (res: HTMLElement): HTMLElement => {
    const done = btn('DONE', () => close(), 'fx-modal__cancel');
    window.setTimeout(() => done.focus(), 30);
    return h('div', { class: 'fx-gamble__end' }, res, done);
  };

  // ── The Shuffler ────────────────────────────────────────────────────
  function shuffler(): void {
    const fee = feeFor(state.cash, SHUFFLER.feeFraction);
    const locked = !state.shop.comboUnlocked;
    const broke = fee < GAMBLE.minStake;
    const m = cap();
    const pay = h('button', { class: 'fx-modal__choice fx-tagbox', type: 'button', onClick: () => buyChain(fee) },
      boxTag(`SET MY CHAIN TO ${SHUFFLER.chain}`),
      h('span', { class: 'fx-gamble__odds' }, `PAY ${Math.round(SHUFFLER.feeFraction * 100)}% · ${formatMoney(fee)}`),
      h('span', {}, `Your shuffle chain jumps to ${SHUFFLER.chain} in a row: ×${m.toFixed(2)} on every shuffle while you keep it going (3 seconds between shuffles).`),
    ) as HTMLButtonElement;
    pay.disabled = broke || locked;
    body.replaceChildren(
      h('p', {}, locked
        ? '"No chain to run, friend. Pick up the Shuffle Chain in the Pro Shop and come find me."'
        : broke
        ? `"No cash, no tricks." (He wants at least ${formatMoney(GAMBLE.minStake)}.)`
        : '"Watch the hands, not the cards." He riffles a deck so fast it hums. "A quarter of your cash and I\'ll run your chain up to five hundred."'),
      h('div', { class: 'fx-modal__choices' }, pay),
      foot(),
    );
    focusFirst();
  }
  function buyChain(fee: number): void {
    if (mode !== 'open' || !placeStake(state, fee)) { shuffler(); return; }
    mode = 'done';
    paidChain = true;
    // Hold the chain while this window is open; the real grace starts on close.
    setBoughtChain(state.combo, SHUFFLER.chain, 10 * 60_000);
    state.events.emit('comboChange', { count: state.combo.count, multiplier: currentMult() });
    gameAudio.coinWin();
    state.markChanged();
    body.replaceChildren(doneRow(h('div', { class: 'fx-gamble__result is-win', aria: { live: 'assertive' } },
      h('b', {}, `CHAIN ${state.combo.count} · ×${currentMult().toFixed(2)}`),
      h('span', {}, `Paid ${formatMoney(fee)}. Get shuffling: you have a few seconds after closing this, then 3 seconds between shuffles to keep it.`),
    )));
  }

  // ── Cash Prize ──────────────────────────────────────────────────────
  function prize(): void {
    const fee = feeFor(state.cash, PRIZE.feeFraction);
    const broke = fee < GAMBLE.minStake;
    const n = PRIZE.wheel.length;
    const slice = 360 / n;
    const wheel = h('div', {
      class: 'fx-wheel__disc',
      style: { background: `conic-gradient(${PRIZE.wheel.map((_, i) => `${SLICE_COLORS[i % SLICE_COLORS.length]} ${i * slice}deg ${(i + 1) * slice}deg`).join(', ')})` },
    },
      ...PRIZE.wheel.map((mult, i) => h('span', {
        class: 'fx-wheel__label' + (mult >= 5 ? ' is-top' : ''),
        style: { transform: `rotate(${(i + 0.5) * slice}deg) translateY(-72px) rotate(90deg)` },
      }, '$' + formatShort(fee * mult))),
      h('span', { class: 'fx-wheel__hub' }, '$'),
    );
    const stage = h('div', { class: 'fx-wheel', aria: { hidden: 'true' } },
      h('span', { class: 'fx-wheel__pointer' }), wheel);
    const prompt = h('p', { class: 'fx-gamble__prompt', aria: { live: 'polite' } },
      broke ? 'NOT ENOUGH CASH TO PLAY' : `PAY ${formatMoney(fee)} (${Math.round(PRIZE.feeFraction * 100)}%) · SPIN TO WIN UP TO ${formatMoney(fee * Math.max(...PRIZE.wheel))}`);
    const spin = btn('SPIN THE WHEEL', () => void go());
    spin.disabled = broke;
    body.replaceChildren(
      h('p', {}, broke
        ? `"Come back with a little more in your pocket!" (Spins cost at least ${formatMoney(GAMBLE.minStake)}.)`
        : '"Step right up! A quarter of your cash buys a spin, and every slice pays out. Who\'s feeling lucky?"'),
      stage,
      prompt,
      h('div', { class: 'fx-gamble__picks' }, spin),
      foot(),
    );
    focusFirst();

    async function go(): Promise<void> {
      if (mode !== 'open' || !placeStake(state, fee)) { prize(); return; }
      mode = 'playing';
      spin.disabled = true;
      body.querySelectorAll<HTMLButtonElement>('.fx-gamble__foot button').forEach((b) => (b.disabled = true));
      const idx = spinPrizeWheel();
      const jitter = (Math.random() - 0.5) * slice * 0.6;
      const turn = 360 * 6 - (idx + 0.5) * slice + jitter;
      const ms = reduced ? 150 : 3600;
      prompt.textContent = 'SPINNING…';
      gameAudio.coinSpin();
      wheel.style.transition = `transform ${ms}ms cubic-bezier(.12, .7, .16, 1)`;
      requestAnimationFrame(() => { wheel.style.transform = `rotate(${turn}deg)`; });
      await new Promise<void>((r) => window.setTimeout(r, ms + 150));
      const mult = PRIZE.wheel[idx]!;
      const won = fee * mult;
      payWager(state, fee, mult);
      if (mult >= 1) gameAudio.coinWin(); else gameAudio.coinLose();
      mode = 'done';
      wheel.querySelectorAll('.fx-wheel__label')[idx]?.classList.add('is-hit');
      prompt.textContent = `×${mult} SLICE`;
      body.querySelector('.fx-gamble__foot')?.remove();
      spin.remove();
      const profit = won - fee;
      body.appendChild(doneRow(h('div', { class: `fx-gamble__result ${profit >= 0 ? 'is-win' : 'is-lose'}`, aria: { live: 'assertive' } },
        h('b', {}, `YOU WIN ${formatMoney(won)}`),
        h('span', {}, profit > 0 ? `That's ${formatMoney(profit)} more than you paid. "We have a winner!"`
          : profit === 0 ? 'Your money back. "Nobody leaves empty-handed!"'
          : `Paid ${formatMoney(fee)}. "Better luck on the next spin!"`),
      )));
    }
  }

  if (kind === 'shuffler') shuffler(); else prize();
  return backdrop;
}
