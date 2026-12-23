/**
 * Which news pop-ups the player wants (Stats > Pop-ups). Kept per device,
 * like the sound setting. Both start switched on.
 */
export type PopupKind = 'pool' | 'weekly';

const key = (kind: PopupKind): string => `52game:popup:${kind}`;
const SEEN_KEY = '52game:weekly-seen';

export function popupOn(kind: PopupKind): boolean {
  try { return localStorage.getItem(key(kind)) !== '0'; } catch { return true; }
}

export function setPopupOn(kind: PopupKind, on: boolean): void {
  try { localStorage.setItem(key(kind), on ? '1' : '0'); } catch { /* storage blocked */ }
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
