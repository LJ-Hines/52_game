/**
 * Which news pop-ups the player wants (Stats > Pop-ups). Kept per device,
 * like the sound setting. All start switched on.
 */
export type PopupKind = 'pool' | 'weekly' | 'news' | 'match';

const listeners = new Set<() => void>();
/** Run `fn` whenever a switch is flipped. Returns an unsubscribe function. */
export function onPopupChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

const key = (kind: PopupKind): string => `52game:popup:${kind}`;
const SEEN_KEY = '52game:weekly-seen';
const MATCH_KEY = '52game:match-last';

export function popupOn(kind: PopupKind): boolean {
  try { return localStorage.getItem(key(kind)) !== '0'; } catch { return true; }
}

export function setPopupOn(kind: PopupKind, on: boolean): void {
  try { localStorage.setItem(key(kind), on ? '1' : '0'); } catch { /* storage blocked */ }
  for (const fn of listeners) fn();
}

/** The last week whose recap this device has shown. */
let seenWeek = '';
export function weeklySeen(): string {
  try { return localStorage.getItem(SEEN_KEY) ?? seenWeek; } catch { return seenWeek; }
}

export function setWeeklySeen(week: string): void {
  seenWeek = week;
  try { localStorage.setItem(SEEN_KEY, week); } catch { /* storage blocked */ }
}

/** When this device last showed a matched shuffle (0 if it never has). */
let matchAt = 0;
export function matchLastAt(): number {
  try { return Number(localStorage.getItem(MATCH_KEY)) || matchAt; } catch { return matchAt; }
}

export function setMatchLastAt(at: number): void {
  matchAt = at;
  try { localStorage.setItem(MATCH_KEY, String(at)); } catch { /* storage blocked */ }
}
