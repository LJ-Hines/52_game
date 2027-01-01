/**
 * MissionsCard — the missions on the Daily tab: today's Daily Hands and this
 * week's (harder) Weekly Missions, each with a countdown to reset.
 *
 * Built once per mission set and updated in place (at most 4×/s), so a
 * completed mission can play its flash: the row blinks gold and a COMPLETE
 * stamp pops in.
 */
import type { GameState } from '../game/state';
import {
  type DailyObjective, type DailyProgress, currentValue, targetValue, missionEndsAt,
} from '../game/dailyHands';
import { h } from '../utils/dom';
import { boxTag, tagBoxClass } from './tagBox';
import { formatShort } from '../utils/format';

type Kind = 'daily' | 'weekly';

function timeLeft(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000));
  const d = Math.floor(m / 1440), hh = Math.floor((m % 1440) / 60), mm = m % 60;
  return d > 0 ? `${d}d ${hh}h` : hh > 0 ? `${hh}h ${mm}m` : `${mm}m`;
}

/** How many of a set are done. */
export function missionsDone(set: DailyProgress): { done: number; total: number } {
  return { done: set.objectives.filter((o) => set.completed[o.id]).length, total: set.objectives.length };
}

/** Missions dealt before labels were cut to fit a phone keep their old words. */
const shortLabel = (s: string): string => s
  .replace(/^Discover (.+) for the collection$/, 'Collect $1')
  .replace(/^Find (.+ flushes in every suit)$/, '$1')
  .replace(' (any suit)', '');

export function MissionsCard(state: GameState): HTMLElement {
  const root = h('div', { class: 'fx-msn' });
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

  let builtKey = '';
  function paint(): void {
    const key = JSON.stringify([state.daily.dateKey, state.weekly.dateKey]);
    if (key !== builtKey) {
      builtKey = key;
      root.replaceChildren(section('daily'), section('weekly'));
    }
    const now = Date.now();
    for (const k of ['daily', 'weekly'] as const) {
      const set = setOf(k);
      const sec = root.querySelector<HTMLElement>(`.fx-msn__set[data-kind="${k}"]`)!;
      const left = sec.querySelector<HTMLElement>('.fx-msn__left')!;
      const { done, total } = missionsDone(set);
      const lt = `${done}/${total} · ${timeLeft(missionEndsAt(k) - now)} left`;
      if (left.textContent !== lt) left.textContent = lt;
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
    const row = root.querySelector<HTMLElement>(`.fx-msn__set[data-kind="${kind}"] .fx-msn__row[data-id="${id}"]`);
    if (!row) return;
    row.classList.remove('is-flash');
    requestAnimationFrame(() => row.classList.add('is-flash'));
  }

  const offs = [
    state.events.on('change', schedule),
    state.events.on('dailyComplete', (ev) => flash(ev.kind ?? 'daily', ev.id)),
  ];
  const minute = window.setInterval(schedule, 30_000);
  paint();
  (root as { __cleanup?: () => void }).__cleanup = () => {
    for (const f of offs) f();
    window.clearInterval(minute);
    if (timer !== null) window.clearTimeout(timer);
  };
  return root;
}
