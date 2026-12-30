/**
 * MissionsCard — the side rail's missions window: today's Daily Hands and
 * this week's (harder) Weekly Missions, each with a countdown to reset.
 *
 * Collapses itself while you sit at a table (the floor keeps your choice).
 * On phones it's a tab of the dock instead, so it never collapses there.
 *
 * Built once per mission set and updated in place (at most 4×/s), so a
 * completed mission can play its flash: the row blinks gold, a COMPLETE
 * stamp pops in and the window's counter flashes.
 */
import type { GameState } from '../game/state';
import {
  type DailyObjective, type DailyProgress, currentValue, targetValue, missionEndsAt,
} from '../game/dailyHands';
import { h } from '../utils/dom';
import { boxTag, tagBoxClass } from './tagBox';
import { formatShort } from '../utils/format';

type Kind = 'daily' | 'weekly';

const MIN_KEY = '52game.missions.minimized';
const readMin = (): boolean => { try { return localStorage.getItem(MIN_KEY) === '1'; } catch { return false; } };
const writeMin = (v: boolean): void => { try { localStorage.setItem(MIN_KEY, v ? '1' : '0'); } catch { /* ignore */ } };

function timeLeft(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000));
  const d = Math.floor(m / 1440), hh = Math.floor((m % 1440) / 60), mm = m % 60;
  return d > 0 ? `${d}d ${hh}h` : hh > 0 ? `${hh}h ${mm}m` : `${mm}m`;
}

export interface MissionsDeps {
  state: GameState;
  /** Missions done out of how many, or null while they're still locked. */
  onCount?: (count: { done: number; total: number } | null) => void;
}

/** Missions dealt before labels were cut to fit a phone keep their old words. */
const shortLabel = (s: string): string => s
  .replace(/^Discover (.+) for the collection$/, 'Collect $1')
  .replace(/^Find (.+ flushes in every suit)$/, '$1')
  .replace(' (any suit)', '');

export function MissionsCard({ state, onCount }: MissionsDeps): HTMLElement {
  const phone = window.matchMedia('(max-width: 600px)');
  const count = h('span', { class: 'fx-msn__count' }, '');
  const toggle = h('button', { class: 'fx-msn__toggle', type: 'button' }, '−') as HTMLButtonElement;
  const body = h('div', { class: 'fx-win__body fx-msn__body' });
  const root = h('div', { class: 'fx-item fx-win fx-msn' },
    h('div', { class: 'fx-win__bar' }, h('h3', {}, 'MISSIONS'), count, toggle),
    body,
  );
  const setOf = (k: Kind): DailyProgress => (k === 'daily' ? state.daily : state.weekly);

  function value(obj: DailyObjective, set: DailyProgress): { cur: number; target: number } {
    return { cur: Math.max(0, currentValue(obj.metric, state, set)), target: targetValue(obj.metric) };
  }

  function section(k: Kind): HTMLElement {
    const set = setOf(k);
    return h('section', { class: `${tagBoxClass(k === 'daily' ? 'brass' : 'plum')} fx-msn__set fx-msn__set--${k}`, dataset: { kind: k } },
      boxTag(k === 'daily' ? 'DAILY HANDS' : 'WEEKLY MISSIONS', 'h4'),
      h('span', { class: 'fx-msn__left' }, ''),
      ...set.objectives.map((obj) => h('div', { class: 'fx-msn__row', dataset: { id: obj.id } },
        h('span', { class: 'fx-msn__label' }, shortLabel(obj.label)),
        h('span', { class: 'fx-msn__bar' }, h('span', { class: 'fx-msn__fill' })),
        h('span', { class: 'fx-msn__meta' }, ''),
        h('span', { class: 'fx-msn__stamp', aria: { hidden: 'true' } }, 'COMPLETE!'),
      )),
    );
  }

  // At a table the window starts collapsed (the floor keeps your own choice);
  // opening it there lasts until you stand up.
  let atTable: number | null = null;
  let openAtTable = false;
  const isMin = (): boolean => {
    const t = state.floorMode ? state.floorOpenTableId : null;
    if (t !== atTable) { atTable = t; openAtTable = false; }
    if (phone.matches) return false;
    return t !== null ? !openAtTable : readMin();
  };

  let builtKey = '';
  function build(): void {
    const min = isMin();
    const key = JSON.stringify([state.daily.dateKey, state.weekly.dateKey, min]);
    if (key === builtKey) return;
    builtKey = key;
    root.classList.toggle('is-minimized', min);
    toggle.textContent = min ? '+' : '−';
    toggle.title = min ? 'Show missions' : 'Hide missions';
    toggle.setAttribute('aria-expanded', String(!min));
    body.replaceChildren(...(min ? [] : [section('daily'), section('weekly')]));
  }

  function paint(): void {
    // Missions open with the first Floor Manager.
    root.hidden = !state.missionsUnlocked;
    if (root.hidden) { onCount?.(null); return; }
    build();
    let done = 0, total = 0;
    const now = Date.now();
    for (const k of ['daily', 'weekly'] as const) {
      const set = setOf(k);
      for (const o of set.objectives) { total++; if (set.completed[o.id]) done++; }
      const sec = body.querySelector<HTMLElement>(`.fx-msn__set[data-kind="${k}"]`);
      if (!sec) continue;
      const left = sec.querySelector<HTMLElement>('.fx-msn__left');
      const time = `${timeLeft(missionEndsAt(k) - now)} left`;
      const lt = phone.matches ? time : `${set.objectives.filter((o) => set.completed[o.id]).length}/${set.objectives.length} · ${time}`;
      if (left && left.textContent !== lt) left.textContent = lt;
      for (const obj of set.objectives) {
        const row = sec.querySelector<HTMLElement>(`.fx-msn__row[data-id="${obj.id}"]`);
        if (!row) continue;
        const isDone = !!set.completed[obj.id];
        const v = value(obj, set);
        row.classList.toggle('is-done', isDone);
        const pct = isDone ? 100 : Math.min(100, Math.floor((v.cur / Math.max(1, v.target)) * 100));
        const fill = row.querySelector<HTMLElement>('.fx-msn__fill');
        if (fill && fill.style.width !== pct + '%') fill.style.width = pct + '%';
        const meta = row.querySelector<HTMLElement>('.fx-msn__meta');
        const mt = isDone ? `✓ +$${formatShort(set.awarded[obj.id] ?? 0)}` : `${formatShort(Math.min(v.cur, v.target))} / ${formatShort(v.target)}`;
        if (meta && meta.textContent !== mt) meta.textContent = mt;
      }
    }
    const ct = `${done}/${total}`;
    if (count.textContent !== ct) count.textContent = ct;
    count.classList.toggle('is-done', done === total && total > 0);
    onCount?.({ done, total });
  }

  // Repaint at most 4×/s (and once a minute for the countdowns).
  let timer: number | null = null;
  const schedule = (): void => {
    if (timer !== null) return;
    timer = window.setTimeout(() => { timer = null; if (root.isConnected) paint(); }, 250);
  };

  /** Flash a mission that just completed. */
  function flash(kind: Kind, id: string): void {
    paint();
    const row = body.querySelector<HTMLElement>(`.fx-msn__set[data-kind="${kind}"] .fx-msn__row[data-id="${id}"]`);
    const restart = (el: Element | null, cls: string): void => {
      if (!el) return;
      el.classList.remove(cls);
      requestAnimationFrame(() => el.classList.add(cls));
    };
    restart(row, 'is-flash');
    restart(root, 'is-flash');
  }

  toggle.addEventListener('click', () => {
    if (atTable !== null) openAtTable = !openAtTable;
    else writeMin(!readMin());
    paint();
  });
  const offs = [
    state.events.on('change', schedule),
    state.events.on('dailyComplete', (ev) => flash(ev.kind ?? 'daily', ev.id)),
  ];
  const minute = window.setInterval(schedule, 30_000);
  phone.addEventListener('change', schedule);
  paint();
  (root as { __cleanup?: () => void }).__cleanup = () => {
    for (const f of offs) f();
    window.clearInterval(minute);
    phone.removeEventListener('change', schedule);
    if (timer !== null) window.clearTimeout(timer);
  };
  return root;
}
