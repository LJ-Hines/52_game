/**
 * ComboMeter — the shuffle-chain readout beside the SHUFFLE button.
 *
 *   ×1.250       this shuffle's payout multiplier (+0.1% per shuffle in a row)
 *   CHAIN OF 251   the current chain
 *   ▬▬▬▬▬▬▭▭▭    time left (3s, 6s during Hot Streak) before the chain
 *                slides back down; then, in red, how much of it is left
 *
 * Driven by `comboChange`; the timer bar moves 20 times a second (about a
 * pixel each) and only while a chain is alive.
 */
import type { GameState } from '../game/state';
import { computeMultiplier, slideLeft, windowProgress, chainMultText, CHAIN_STEP_TEXT, COMBO_CONFIG } from '../game/combo';
import { chainCap } from '../game/comboLapse';
import { isHotStreakActive, HOT_STREAK_COMBO_WINDOW_MS } from '../game/consumables';
import { h } from '../utils/dom';
import { replayClass } from './replayClass';

/** Every screen refresh was far more often than the little bar can show. */
const BAR_MS = 50;

export function ComboMeter(state: GameState): { el: HTMLElement; destroy: () => void } {
  const tag = h('b', { class: 'fx-tagbox__tag' }, 'SHUFFLE CHAIN');
  const mult = h('span', { class: 'fx-combo__mult' }, chainMultText(1));
  const count = h('span', { class: 'fx-combo__count' }, '');
  const fill = h('i', {});
  const el = h('div', {
    class: 'fx-combo fx-tagbox is-idle',
    role: 'status',
    title: `Shuffle chain: every SHUFFLE within 3 seconds of the last adds +${CHAIN_STEP_TEXT} to the payout. Stop and it slides back down until you shuffle again.`,
  },
    tag,
    mult,
    count,
    h('span', { class: 'fx-combo__bar', aria: { hidden: 'true' } }, fill),
  );

  const windowMs = (): number => isHotStreakActive(state.consumables) ? HOT_STREAK_COMBO_WINDOW_MS : COMBO_CONFIG.WINDOW_MS;

  let raf: number | null = null;
  let timer = 0;
  let lastCount = -1;

  function paint(): void {
    // Hidden until the Shuffle Chain is bought in the Pro Shop.
    el.hidden = !state.shop.comboUnlocked;
    const n = Math.floor(state.combo.count);
    const sliding = state.combo.slidAt > 0;
    const tt = sliding ? 'CHAIN FALLING' : 'SHUFFLE CHAIN';
    if (tag.textContent !== tt) tag.textContent = tt;
    const c = chainCap(state);
    const m = computeMultiplier(n, c);
    const atCap = !sliding && n >= COMBO_CONFIG.MIN_ACTIVE && m >= c - 1e-9;
    const mt = chainMultText(m);
    if (mult.textContent !== mt) mult.textContent = mt;
    const ct = n > 0 ? sliding ? 'SHUFFLE TO CATCH IT' : `CHAIN OF ${n.toLocaleString('en-US')}${atCap ? ' · MAX' : ''}` : `+${CHAIN_STEP_TEXT} PER SHUFFLE · BEST ${state.combo.bestChain.toLocaleString('en-US')}`;
    if (count.textContent !== ct) count.textContent = ct;
    el.classList.toggle('is-idle', n === 0);
    el.classList.toggle('is-sliding', sliding);
    el.classList.toggle('is-hot', m >= 1.5);
    el.classList.toggle('is-max', atCap);
    if (n > lastCount && n > 0) {
      // Restart the bump without forcing a layout.
      replayClass(el, 'is-bump');
    }
    lastCount = n;
    // Timer bar: transform only (no layout every frame).
    const tf = `scaleX(${(Math.round((sliding ? slideLeft(state.combo) : windowProgress(state.combo, Date.now(), windowMs())) * 200) / 200).toFixed(3)})`;
    if (fill.style.transform !== tf) fill.style.transform = tf;
  }

  function loop(): void {
    raf = null;
    paint();
    if (state.combo.count > 0 && el.isConnected) timer = window.setTimeout(loop, BAR_MS);
  }
  function kick(): void {
    window.clearTimeout(timer);
    if (raf === null) raf = requestAnimationFrame(loop);
  }

  const offs = [
    state.events.on('comboChange', kick),
    // Cap can change with upgrades / achievements.
    state.events.on('achievement', kick),
    state.events.on('purchase', kick),
  ];
  paint();
  // Opened mid-chain: keep the timer bar moving.
  if (state.combo.count > 0) kick();
  return {
    el,
    destroy: () => {
      for (const f of offs) f();
      if (raf !== null) cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    },
  };
}
