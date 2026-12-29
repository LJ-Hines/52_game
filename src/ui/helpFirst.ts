/**
 * helpFirst — help goes before everything else that pops up by itself.
 *
 * "Help" is a walkthrough (Tutorial.ts), a Floor Manager lesson or a job
 * applicant's window. While one is open, or about to open, the news bubbles,
 * milestone parties, Royal Flush party and the rest hold back. One that is
 * already up when help starts steps aside, and comes back afterwards if the
 * player hadn't had long enough to enjoy it.
 *
 * ADDING A POP-UP THAT OPENS BY ITSELF? Ask `helpFirst()` before it opens, and
 * if it doesn't stop play, call `onStepAside` while it's up. If it does, add it
 * to HOLDS_CHAIN.
 */
const OPEN = '.tut-overlay, .fx-hire:not(.fx-brief, .fx-paytable, .fx-pit)';
/** What the game opens by itself and stops play: the shuffle chain waits for it. */
export const HOLDS_CHAIN = `${OPEN}, .fx-lesson, .fx-mastery, .rf-cel`;
const STEP_ASIDE = 'fx:step-aside';
const CHECK_MS = 200;

type Due = () => boolean;
const sources: Due[] = [];

/** Tell the others when help would open right now if the screen were clear. */
export function addHelpDue(due: Due): void { sources.push(due); }

export const helpOpen = (): boolean => document.querySelector(OPEN) !== null;
/** Help is open, or next in line. */
export const helpFirst = (): boolean => helpOpen() || sources.some((due) => due());

/** Help is opening: clear away whatever can wait. */
export function stepAside(): void { document.dispatchEvent(new Event(STEP_ASIDE)); }
/** Run `fn` if help opens. Returns an unsubscribe function. */
export function onStepAside(fn: () => void): () => void {
  document.addEventListener(STEP_ASIDE, fn);
  return () => document.removeEventListener(STEP_ASIDE, fn);
}

/** Run `fn` now, or as soon as no help is open or next in line. */
export function whenHelpDone(fn: () => void): void {
  if (!helpFirst()) { fn(); return; }
  const timer = window.setInterval(() => {
    if (helpFirst()) return;
    window.clearInterval(timer);
    fn();
  }, CHECK_MS);
}
