/**
 * Runs before the game reads its save (main.ts imports it second, and waits):
 *  - only one tab plays at a time (oneTab.ts);
 *  - a phone on its side is asked to turn back upright. A web page can only
 *    lock the rotation in some installed apps, so the lock is a bonus;
 *  - a long press never opens the phone's own menu (image search and the like).
 */
import './styles/gate.css';
import { h } from './utils/dom';
import { isBenched, takeOver } from './oneTab';

function screenCard(cls: string, title: string, text: string, ...more: HTMLElement[]): HTMLElement {
  return h('div', { class: `gate ${cls}`, role: 'dialog', aria: { label: title } },
    h('div', { class: 'gate__box' }, h('h2', {}, title), h('p', {}, text), ...more));
}

// ---------- Phones stay upright ----------
/** The screen's own size and angle: an open keyboard makes the page wide too. */
function phoneOnItsSide(): boolean {
  if (Math.min(screen.width, screen.height) >= 500 || !matchMedia('(pointer: coarse)').matches) return false;
  const type = screen.orientation?.type;
  if (type) return type.startsWith('landscape');
  return Math.abs((window as { orientation?: number }).orientation ?? 0) === 90;
}

const turn = screenCard('gate--turn', 'Turn your phone upright', '52 Factorial is played upright. Your game is still here.');
turn.querySelector('.gate__box')!.prepend(h('div', { class: 'gate__phone', aria: { hidden: 'true' } }));
function checkTurn(): void {
  const on = phoneOnItsSide();
  if (on !== turn.isConnected) { if (on) document.body.append(turn); else turn.remove(); }
}
checkTurn();
screen.orientation?.addEventListener?.('change', checkTurn);
window.addEventListener('orientationchange', checkTurn);
window.addEventListener('resize', checkTurn);

if (Math.min(screen.width, screen.height) < 500) {
  const o = screen.orientation as (ScreenOrientation & { lock?: (to: string) => Promise<void> }) | undefined;
  try { void o?.lock?.('portrait').catch(() => {}); } catch { /* not allowed here */ }
}

// ---------- No long-press menu ----------
/** Text fields keep theirs, for paste. A mouse's right click is left alone. */
document.addEventListener('contextmenu', (e) => {
  if ((e as PointerEvent).pointerType !== 'touch') return;
  if (e.target instanceof Element && e.target.closest('input, textarea')) return;
  e.preventDefault();
});

// ---------- One tab ----------
/** The player pressed PLAY HERE: skip the title screen. */
export let playNow = false;

if (isBenched()) {
  await new Promise<void>((go) => {
    const card = screenCard('gate--tab', 'Playing in another tab',
      'The game is open in another tab or window, so this one is paused. Your progress is saved.',
      h('button', { type: 'button', onClick: () => { playNow = true; card.remove(); go(); } }, 'PLAY HERE INSTEAD'));
    document.body.append(card);
  });
}
await takeOver();
