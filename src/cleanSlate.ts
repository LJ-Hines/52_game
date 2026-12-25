/**
 * One-time clean slate (January 2027, PR #76): everyone starts from scratch.
 *
 * Imported first by main.ts, so it runs before anything reads storage. The
 * first time this build loads in a browser it deletes everything the game has
 * stored there (saves and backups, the player profile inside the save, the
 * local leaderboard, which tours were seen) except how the player likes the
 * game set up. Then it sets a flag so it never runs again in that browser.
 *
 * A tab still open on the version before keeps saving, so the save and the
 * local leaderboard also moved to new keys it doesn't know (saveSystem.ts,
 * localLeaderboard.ts), and SAVE_VERSION went up so an old exported save
 * can't be imported.
 *
 * To force another wipe in a future build, change WIPE_FLAG and those three.
 */
const WIPE_FLAG = '52game:clean-slate:2027-01';
/** Settings, not progress. */
const KEEP = ['52game:sfx', '52game:music', '52game:ui-scale', '52game:popup', '52game.shopfilter', '52game.missions.minimized'];

try {
  if (localStorage.getItem(WIPE_FLAG) !== '1') {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      const name = k?.toLowerCase() ?? '';
      if (k && name.startsWith('52game') && !KEEP.some((x) => name.startsWith(x))) keys.push(k);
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
