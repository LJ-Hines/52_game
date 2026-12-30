/**
 * One tab plays at a time. The save is shared by every tab in the browser, so
 * two games running side by side wrote over each other's progress.
 *
 * OWNER in localStorage says which tab is playing:
 *   claim:<tab>  a tab that has just opened, waiting for the last one to save
 *   <tab>        that tab is playing
 *   free:<tab>   it closed properly, after saving
 *
 * A tab that opens takes over. The one that was playing hears about it, saves,
 * answers in ANSWER, and reloads into the "playing in another tab" screen (a
 * reload, so nothing of the old game is left running). A tab the browser had
 * put to sleep can't answer, but it can't write either: SaveSystem asks
 * mayWrite() every time, and it finds out as soon as it wakes.
 */
const OWNER = '52game:tab';
const ANSWER = '52game:tab-saved';
/** Kept through the reload: this tab was taken over, so it mustn't take back. */
const BENCHED = '52game:tab-benched';
const LOCK = '52game-tab';
/** How long a new tab waits for the old one to save. */
const WAIT_MS = 1200;

const me = Math.random().toString(36).slice(2, 10);
let playing = false;
let handingOver = false;
let saveFirst: () => void = () => {};

/** Storage can be blocked altogether; then there's no save to protect. */
function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* storage blocked or full */ }
}

/** Whether this tab may write the save. */
export function mayWrite(): boolean {
  if (!playing || handingOver) return true;
  const owner = read(OWNER);
  return owner === null || owner === me || owner === `free:${me}`;
}

/** What to do before another tab takes over. */
export function onHandOver(save: () => void): void {
  saveFirst = save;
}

function standDown(): void {
  if (!playing) return;
  const owner = read(OWNER);
  if (owner === null || owner === me || owner === `free:${me}`) return;
  // Only while the new tab is still waiting: after that it has read the save.
  if (owner.startsWith('claim:')) {
    handingOver = true;
    try { saveFirst(); } finally { handingOver = false; }
    write(ANSWER, owner);
  }
  try { sessionStorage.setItem(BENCHED, '1'); } catch { /* ignore */ }
  location.reload();
}

/** True if this tab was taken over and the other one is still playing. */
export function isBenched(): boolean {
  try {
    if (sessionStorage.getItem(BENCHED) !== '1') return false;
    sessionStorage.removeItem(BENCHED);
  } catch { return false; }
  const owner = read(OWNER);
  const taken = owner !== null && !owner.startsWith('free:');
  // Still benched if the player refreshes this tab.
  if (taken) try { sessionStorage.setItem(BENCHED, '1'); } catch { /* ignore */ }
  return taken;
}

/** Is another tab really there? (One the phone killed never says it closed.) */
async function someoneThere(): Promise<boolean> {
  try {
    if (!navigator.locks) return true;
    return !!(await navigator.locks.query()).held?.some((l) => l.name === LOCK);
  } catch { return true; }
}

function answered(claim: string): Promise<void> {
  return new Promise((done) => {
    const finish = (): void => { window.removeEventListener('storage', check); clearTimeout(timer); done(); };
    const check = (): void => { if (read(ANSWER) === claim) finish(); };
    const timer = setTimeout(finish, WAIT_MS);
    window.addEventListener('storage', check);
    check();
  });
}

/** Make this the tab that plays. Resolves once it's safe to read the save. */
export async function takeOver(): Promise<void> {
  try { sessionStorage.removeItem(BENCHED); } catch { /* ignore */ }
  const before = read(OWNER);
  if (before !== null && !before.startsWith('free:') && await someoneThere()) {
    const claim = `claim:${me}`;
    write(OWNER, claim);
    await answered(claim);
  }
  write(OWNER, me);
  playing = true;
  // Held until the tab closes, however it closes.
  try { void navigator.locks?.request(LOCK, { mode: 'shared' }, () => new Promise<void>(() => {})).catch(() => {}); } catch { /* not supported */ }

  window.addEventListener('storage', (e) => { if (e.key === OWNER) standDown(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) standDown(); });
  window.addEventListener('pagehide', () => { if (read(OWNER) === me) write(OWNER, `free:${me}`); });
  // Back button: this is the old page, and the save may have moved on since.
  window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
}
