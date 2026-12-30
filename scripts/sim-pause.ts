/** What a pause of PAUSE seconds (default 15) does to the bots' Shuffle Chain. */
import { COMBO_CONFIG, slideChain, type ComboState } from '../src/game/combo';

export function pauseChain(c: ComboState, speed = 1): void {
  if (!c.count) return;
  const now = Date.now();
  c.lastClickAt = now - Number(process.env.PAUSE ?? 15) * 1000;
  slideChain(c, 1, COMBO_CONFIG.BASE_CAP, now, undefined, speed);
  c.lastClickAt = now;
  c.slidAt = 0;
}
