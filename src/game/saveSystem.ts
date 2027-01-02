import { mayWrite } from '../oneTab';
import { GameState, SAVE_VERSION, StateSnapshot } from './state';
import { slimArchive } from './uniqueShuffle';

const STORAGE_KEY = '52game:save:v5';
const BACKUP_KEY = '52game:save:v5.backup';
/** Saves from before a clean slate (cleanSlate.ts), cleared on every load: a
 *  tab left open on an old version can still write one. */
const LEGACY_KEYS = [
  '52game:save:v1', '52game:save:v1.backup',
  '52game:save:v2', '52game:save:v2.backup',
  '52game:save:v3', '52game:save:v3.backup',
  '52game:save:v4', '52game:save:v4.backup',
] as const;

/** Browsers allow roughly 5M characters of localStorage per site. Keep a
 *  backup copy only while main + backup fit comfortably inside that. */
const BACKUP_MAX_CHARS = 1_800_000;

const isQuotaError = (err: unknown): boolean => err instanceof DOMException
  && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22);

/** The biggest top-level parts of a save, e.g. "handCollection 0.3 MB". */
function biggestParts(snap: object, n = 2): string {
  return Object.entries(snap)
    .map(([k, v]) => [k, JSON.stringify(v ?? null).length] as const)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k, len]) => `${k} ${(len / 1024 / 1024).toFixed(1)} MB`)
    .join(', ');
}

export interface SaveOptions {
  /** Write a backup copy before overwriting main save. */
  backup?: boolean;
}

/**
 * SaveSystem — localStorage-based. Versioned. Defensive load (try/catch, backup).
 * Beta scope: no IndexedDB, no remote sync.
 */
export class SaveSystem {
  /** When true, save() becomes a no-op. Used during reset/reload to prevent
   *  the unload handlers from re-writing the cleared save. */
  private suspended = false;
  private warnedBig = false;

  constructor(private readonly state: GameState) {}

  /** Permanently disable saving for the rest of this page lifetime. */
  suspend(): void {
    this.suspended = true;
  }

  save(opts: SaveOptions = { backup: true }): boolean {
    // Another tab has the game now (oneTab.ts): leave its save alone.
    if (this.suspended || !mayWrite()) return false;
    this.state.lastSaveAttemptAt = Date.now();
    let snap: StateSnapshot;
    let json: string;
    try {
      snap = this.state.saveJSON();
      json = JSON.stringify(snap);
    } catch (err) {
      this.state.lastSaveError = 'Serialize failed';
      console.error('[SaveSystem] toJSON/stringify failed:', err);
      return false;
    }
    try {
      // A backup doubles the space used, so only keep one while both copies
      // fit; a big save drops it rather than failing the main write.
      if (opts.backup && json.length <= BACKUP_MAX_CHARS) {
        const existing = localStorage.getItem(STORAGE_KEY);
        if (existing) {
          try { localStorage.setItem(BACKUP_KEY, existing); }
          catch (err) { if (isQuotaError(err)) localStorage.removeItem(BACKUP_KEY); else throw err; }
        }
      } else {
        localStorage.removeItem(BACKUP_KEY);
      }
      this.writeMain(snap, json);
    } catch (err) {
      // localStorage quota exceeded (~5 MB per site, shared with anything
      // else on this address). Name the biggest parts so it can be traced.
      const parts = biggestParts(snap);
      this.state.lastSaveError = isQuotaError(err)
        ? `Storage full (${(json.length / 1024 / 1024).toFixed(1)} MB · ${parts})`
        : 'Save failed';
      console.error('[SaveSystem] localStorage write failed:', err, {
        bytes: json.length,
        parts,
        otherKeys: Object.keys(localStorage).map((k) => `${k}: ${(localStorage.getItem(k)?.length ?? 0)}`),
      });
      return false;
    }
    this.state.lastSaveAt = Date.now();
    this.state.lastSaveError = null;
    if (json.length > BACKUP_MAX_CHARS && !this.warnedBig) {
      this.warnedBig = true;
      console.warn(`[SaveSystem] large save (${(json.length / 1024 / 1024).toFixed(1)} MB, no backup kept): ${biggestParts(snap, 4)}`);
    }
    if (import.meta.env.DEV) {
      // Dev-only diagnostic — confirms the snapshot that hit disk has the
      // values you just bought. If you ever see lines:11 here followed by
      // lines:9 after a reload, the bug is in load(), not save().
      // eslint-disable-next-line no-console
      console.log('[SaveSystem.save]', {
        bytes: json.length,
        lines: snap.lines.length,
        cash: snap.cash,
        autoShuffleSpeedTier: snap.shop.autoShuffleSpeedTier,
        handsPerLineTier: snap.shop.handsPerLineTier,
        autoShuffleUnlocked: snap.shop.autoShuffleUnlocked,
        ts: new Date(snap.lastSaveAt).toISOString(),
      });
    }
    return true;
  }

  /** Write the main save. If the browser says storage is full, free the
   *  backup, then leave out archived shuffles (a gallery, not progress)
   *  rather than lose the save itself. Throws if nothing fits. */
  private writeMain(snap: StateSnapshot, json: string): void {
    const attempts: (() => string)[] = [() => json];
    const archive = snap.shuffleArchive;
    if (archive) {
      attempts.push(() => JSON.stringify({ ...snap, shuffleArchive: slimArchive(archive, 50) }));
      attempts.push(() => JSON.stringify({ ...snap, shuffleArchive: { ...archive, records: [] } }));
    }
    let last: unknown;
    try { localStorage.setItem(STORAGE_KEY, json); return; }
    catch (err) { if (!isQuotaError(err)) throw err; }
    localStorage.removeItem(BACKUP_KEY);
    for (const make of attempts) {
      try { localStorage.setItem(STORAGE_KEY, make()); return; }
      catch (err) { if (!isQuotaError(err)) throw err; last = err; }
    }
    throw last;
  }

  load(): boolean {
    for (const k of LEGACY_KEYS) {
      try { localStorage.removeItem(k); } catch { /* ignore */ }
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    try {
      const parsed = JSON.parse(raw) as StateSnapshot;
      if (parsed.version !== SAVE_VERSION) {
        console.warn('[SaveSystem] save version mismatch; ignoring.');
        return false;
      }
      this.state.loadFromJSON(parsed);
      if (import.meta.env.DEV) {
        // eslint-disable-next-line no-console
        console.log('[SaveSystem.load]', {
          bytes: raw.length,
          lines: parsed.lines.length,
          cash: parsed.cash,
          autoShuffleSpeedTier: parsed.shop.autoShuffleSpeedTier,
          handsPerLineTier: parsed.shop.handsPerLineTier,
          autoShuffleUnlocked: parsed.shop.autoShuffleUnlocked,
          savedAt: new Date(parsed.lastSaveAt).toISOString(),
        });
      }
      return true;
    } catch (err) {
      console.error('[SaveSystem] load failed; trying backup:', err);
      const backup = localStorage.getItem(BACKUP_KEY);
      if (backup) {
        try {
          const parsed = JSON.parse(backup) as StateSnapshot;
          this.state.loadFromJSON(parsed);
          return true;
        } catch (err2) {
          console.error('[SaveSystem] backup also failed:', err2);
        }
      }
      return false;
    }
  }

  clear(): void {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(BACKUP_KEY);
  }

  /** Export to clipboard-friendly string (base64 of JSON). */
  exportSave(): string {
    const json = JSON.stringify(this.state.saveJSON());
    return btoa(unescape(encodeURIComponent(json)));
  }

  /** Import from string produced by exportSave. Returns true on success. */
  importSave(encoded: string): boolean {
    try {
      const json = decodeURIComponent(escape(atob(encoded.trim())));
      const parsed = JSON.parse(json) as StateSnapshot;
      if (parsed.version !== SAVE_VERSION) return false;
      this.state.home = null;
      this.state.loadFromJSON(parsed);
      this.save();
      return true;
    } catch (err) {
      console.error('[SaveSystem] import failed:', err);
      return false;
    }
  }
}
