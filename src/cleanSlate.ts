/**
 * One-time clean slate (28 Oct 2026).
 *
 * Imported first by main.ts, so it runs before anything reads storage.
 * The first time this build loads in a browser it deletes every key the
 * game has ever stored there: saves and save backups (all versions), the
 * player profile inside the save, the local leaderboard, the tutorial
 * flag, sound and panel settings. Then it sets a flag so it never runs
 * again in that browser.
 *
 * To force another wipe in a future build, change WIPE_FLAG.
 */
const WIPE_FLAG = '52game:clean-slate:2026-10-28';

try {
  if (localStorage.getItem(WIPE_FLAG) !== '1') {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.toLowerCase().startsWith('52game')) keys.push(k);
    }
    for (const k of keys) localStorage.removeItem(k);
    try { sessionStorage.clear(); } catch { /* ignore */ }
    localStorage.setItem(WIPE_FLAG, '1');
    console.info(`[52!] Clean slate: removed ${keys.length} saved item(s).`);
  }
} catch {
  /* storage blocked (private mode etc.): nothing to wipe */
}

export {};
