/**
 * ComboMeter — the shuffle-chain readout beside the SHUFFLE button.
 *
 *   ×1.2500      this shuffle's payout multiplier (+0.05% per shuffle in a row)
 *   501 IN A ROW   the current chain
 *   ▬▬▬▬▬▬▭▭▭    time left (3s, 6s during Hot Streak) before the chain resets
 *
 * Driven by `comboChange`; the timer bar animates with rAF only while a
 * chain is alive.
 */
import type { GameState } from '../game/state';
import { computeMultiplier, effectiveComboCap, windowProgress, chainMultText, CHAIN_STEP_TEXT, COMBO_CONFIG } from '../game/combo';
import { computeAngelEffects } from '../game/angelPrestige';
import { isHotStreakActive, HOT_STREAK_COMBO_WINDOW_MS } from '../game/consumables';
import { h } from '../utils/dom';
import { replayClass } from './replayClass';

export function ComboMeter(state: GameState): { el: HTMLElement; destroy: () => void } {
  const tag = h('b', { class: 'fx-tagbox__tag' }, 'SHUFFLE CHAIN');
  const mult = h('span', { class: 'fx-combo__mult' }, chainMultText(1));
  const count = h('span', { class: 'fx-combo__count' }, '');
  const fill = h('i', {});
  const el = h('div', {
    class: 'fx-combo fx-tagbox is-idle',
    role: 'status',
    title: `Shuffle chain: every SHUFFLE within 3 seconds of the last adds +${CHAIN_STEP_TEXT} to the payout.`,
  },
    tag,
    mult,
    count,
    h('span', { class: 'fx-combo__bar', aria: { hidden: 'true' } }, fill),
  );

  const cap = (): number => effectiveComboCap(
    computeAngelEffects(state.angel.levels, state.angel.angelsLifetime).comboCap,
    state.achievementTiers['combo_chainer'] ?? 0,
  );
  const windowMs = (): number => isHotStreakActive(state.consumables) ? HOT_STREAK_COMBO_WINDOW_MS : COMBO_CONFIG.WINDOW_MS;

  let raf: number | null = null;
  let lastCount = -1;

  function paint(): void {
    // Hidden until the Shuffle Chain is bought in the Pro Shop.
    el.hidden = !state.shop.comboUnlocked;
    const n = state.combo.count;
    // Say why the bar refilled: the chain was saved, once.
    const tt = n > 0 && state.combo.saved ? 'CHAIN SAVED' : 'SHUFFLE CHAIN';
    if (tag.textContent !== tt) tag.textContent = tt;
    const c = cap();
    const m = computeMultiplier(n, c);
    const atCap = n >= COMBO_CONFIG.MIN_ACTIVE && m >= c - 1e-9;
    const mt = chainMultText(m);
    if (mult.textContent !== mt) mult.textContent = mt;
    const ct = n > 0 ? `${n.toLocaleString('en-US')} IN A ROW${atCap ? ' · MAX' : ''}` : `+${CHAIN_STEP_TEXT} PER SHUFFLE · BEST ${state.combo.bestChain.toLocaleString('en-US')}`;
    if (count.textContent !== ct) count.textContent = ct;
    el.classList.toggle('is-idle', n === 0);
    el.classList.toggle('is-hot', m >= 1.5);
    el.classList.toggle('is-max', atCap);
    if (n > lastCount && n > 0) {
      // Restart the bump without forcing a layout.
      replayClass(el, 'is-bump');
    }
    lastCount = n;
    // Timer bar: transform only (no layout every frame).
    const tf = `scaleX(${(Math.round(windowProgress(state.combo, Date.now(), windowMs()) * 200) / 200).toFixed(3)})`;
    if (fill.style.transform !== tf) fill.style.transform = tf;
  }

  function loop(): void {
    raf = null;
    paint();
    if (state.combo.count > 0 && el.isConnected) raf = requestAnimationFrame(loop);
  }
  function kick(): void {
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
    },
  };
}
