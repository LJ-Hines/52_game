/**
 * ComboMeter — the shuffle-chain readout beside the SHUFFLE button.
 *
 *   ×1.250       this shuffle's payout multiplier (+0.1% per shuffle in a row)
 *   CHAIN OF 251   the current chain
 *   ▬▬▬▬▬▬▭▭▭    time left (3s, 6s during Hot Streak) before the chain
 *                slides back down; then, in red, how much of it is left
 *   MAX 0:42     on the tag at the cap: time held, until Chain Keeper is done
 *
 * Driven by `comboChange`; the timer bar moves 20 times a second (about a
 * pixel each) and only while a chain is alive.
 */
import type { GameState } from '../game/state';
import { computeMultiplier, slideLeft, windowProgress, chainMultText, atCap, COMBO_CONFIG } from '../game/combo';
import { chainCap, chainWaiting, chainSpeedOf, chainStepOf } from '../game/comboLapse';
import { isHotStreakActive, HOT_STREAK_COMBO_WINDOW_MS } from '../game/consumables';
import { ACHIEVEMENTS } from '../game/achievements';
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
  },
    tag,
    mult,
    count,
    h('span', { class: 'fx-combo__bar', aria: { hidden: 'true' } }, fill),
  );

  /** "MAX 0:42" while the cap is held and there's a Chain Keeper tier left to earn. */
  const holdText = (): string => {
    const sec = Math.floor((state.combo.held + Math.max(0, Date.now() - state.combo.lastClickAt)) / 1000);
    return `MAX ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  };
  const windowMs = (): number => isHotStreakActive(state.consumables) ? HOT_STREAK_COMBO_WINDOW_MS : COMBO_CONFIG.WINDOW_MS;

  let raf: number | null = null;
  let timer = 0;
  let lastCount = -1;

  function paint(): void {
    // Hidden until the Shuffle Chain is bought in the Pro Shop.
    el.hidden = !state.shop.comboUnlocked;
    const n = Math.floor(state.combo.count);
    const waiting = chainWaiting(state);
    const sliding = state.combo.slidAt > 0 && !waiting;
    const c = chainCap(state);
    const speed = chainSpeedOf(state);
    const step = chainStepOf(state);
    const m = computeMultiplier(n, c, speed);
    const max = atCap(state.combo, c, speed);
    const keeping = max && (state.achievementTiers['chain_keeper'] ?? 0) < ACHIEVEMENTS.chain_keeper!.tiers.length;
    const tt = sliding ? 'CHAIN FALLING' : waiting ? 'WARM HANDS' : keeping ? holdText() : 'SHUFFLE CHAIN';
    if (tag.textContent !== tt) tag.textContent = tt;
    const tip = `Shuffle chain: every SHUFFLE within 3 seconds of the last adds +${step} to the payout. Stop and it slides back down until you shuffle again.`;
    if (el.title !== tip) el.title = tip;
    const mt = chainMultText(m);
    if (mult.textContent !== mt) mult.textContent = mt;
    const ct = n > 0 ? sliding ? 'SHUFFLE TO CATCH IT' : waiting ? 'YOUR CHAIN WAITS HERE' : `CHAIN OF ${n.toLocaleString('en-US')}${max ? ' · MAX' : ''}` : `+${step} PER SHUFFLE · BEST ${state.combo.bestChain.toLocaleString('en-US')}`;
    if (count.textContent !== ct) count.textContent = ct;
    el.classList.toggle('is-idle', n === 0);
    el.classList.toggle('is-sliding', sliding);
    el.classList.toggle('is-hot', m >= 1.5);
    el.classList.toggle('is-max', max);
    if (n > lastCount && n > 0) {
      // Restart the bump without forcing a layout.
      replayClass(el, 'is-bump');
    }
    lastCount = n;
    // Timer bar: transform only (no layout every frame).
    const tf = `scaleX(${(Math.round((waiting ? 1 : sliding ? slideLeft(state.combo) : windowProgress(state.combo, Date.now(), windowMs())) * 200) / 200).toFixed(3)})`;
    if (fill.style.transform !== tf) fill.style.transform = tf;
  }

  function loop(): void {
    raf = null;
    paint();
    if (state.combo.count > 0 && el.isConnected) timer = window.setTimeout(loop, chainWaiting(state) ? 500 : BAR_MS);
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
