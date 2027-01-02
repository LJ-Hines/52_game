/**
 * newMarks: the NEW tags inside a storefront tab. Things in the open section
 * wear one for as long as it stays open, and stop counting on the menu once
 * it has been open for a moment (a tab may only be passing through a section
 * on its way to the one a news bubble points at).
 */
import type { GameState } from '../game/state';
import { markSeen, unseen, type NewsTab } from '../game/whatsNew';

const LOOK_MS = 500;

export function NewMarks(state: GameState, tab: NewsTab): {
  /** Call on every sync with what's in the open section. */
  look: (section: string, ids: readonly string[]) => void;
  has: (id: string) => boolean;
  /** How many of these still wait to be seen. */
  count: (ids: readonly string[]) => number;
  /** Changes when a tag would. */
  key: () => string;
  off: () => void;
} {
  const marks = new Set<string>();
  const timers = new Map<string, number>();
  let at = '';
  const stop = (): void => { for (const t of timers.values()) window.clearTimeout(t); timers.clear(); };
  return {
    look(section, ids) {
      if (section !== at) { at = section; marks.clear(); stop(); }
      const waiting = unseen(state, tab);
      for (const id of ids) {
        if (timers.has(id) || !waiting.includes(id)) continue;
        marks.add(id);
        timers.set(id, window.setTimeout(() => {
          timers.delete(id);
          markSeen(state, tab, [id]);
          state.markChanged();
        }, LOOK_MS));
      }
    },
    has: (id) => marks.has(id),
    count: (ids) => { const w = unseen(state, tab); return ids.filter((id) => w.includes(id)).length; },
    key: () => `${[...marks].join()}|${unseen(state, tab).join()}`,
    off: stop,
  };
}
