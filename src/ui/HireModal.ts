/**
 * HireModal — a job applicant asks to be your Floor / Casino Manager.
 *
 *   HIRE      → they join the staff and walk to their post on the floor,
 *               then the window shows how they work (GOT IT closes it)
 *   There's no way to turn an applicant down (Dec 2026, the person's ask):
 *   no NOT NOW, and Esc / backdrop don't close the pitch. Applicants also
 *   wait on the floor until they're hired (visitors.ts).
 *
 *   Floor Manager (2 tables): missions and tip jars. Later he teaches hot
 *     tables (3 tables), popularity (4), and visitors (StaffTours.ts).
 *   Pit Boss (6 tables): challenges, Lucky Charms.
 *   Casino Manager (10 tables): opens pay tables for good, and walks you
 *     through one (PayTableTour).
 *
 * StaffBriefModal (bottom): click a hired manager on the floor and they go
 * over everything they do again — plus what's happening right now.
 */
import type { ViewId } from '../game/state';
import type { GameState } from '../game/state';
import {
  STAFF_ROLES, engageVisitor, releaseVisitor, hireStaff, type StaffRole,
} from '../game/visitors';
import { HOT, LESSONS, LESSON_IDS, TIPS, tipsFull, tipFill, type Lesson } from '../game/floorManager';
import { RUSH } from '../game/rushHour';
import { h } from '../utils/dom';
import { stepAside } from './helpFirst';
import { staffPortrait } from './CasinoFloor';
import { tagBox } from './tagBox';
import { PAY_STEP } from '../game/payTables';
import { Tutorial, FM_TOUR_FLAG_KEY, PB_TOUR_FLAG_KEY, PAY_TOUR_FLAG_KEY, TOUR_EVENT, type TourEventDetail } from './Tutorial';
import { missionsDone } from './MissionsCard';
import { startFloorManagerTour, startPitBossTour } from './StaffTours';
import { startPayTableTour } from './PayTableTour';
import { metCasinoManager } from './openingTour';

interface Deps {
  state: GameState;
  role: StaffRole;
  onClose?: () => void;
}

const PITCH: Record<StaffRole, string> = {
  floor: 'Two tables already, boss? You need someone on the floor. I\'ll set you goals and look after the tips.',
  pit: 'Six tables and nobody handing out jobs? Finish one of mine and you win a box with a Lucky Charm in it.',
  casino: 'Ten tables! That\'s a real casino, and it needs someone on the books. Hire me and you set the prices.',
};

/** They gave the opening tour, and said they'd be back. */
const PITCH_AGAIN = 'Ten tables! Remember me, boss? I said I\'d be back. A casino this big needs someone on the books. Hire me and you set the prices.';

/** One thing a manager looks after: a line for the job pitch, the whole story
 *  for the refresher, and (there) a button to where it happens. */
interface Duty { id: string; icon: string; name: string; short: string; full: string; go?: { label: string; run: () => void } }

const DUTIES: Record<StaffRole, Duty[]> = {
  floor: [
    { id: 'missions', icon: '📋', name: 'MISSIONS', short: 'Daily and weekly goals that pay cash.',
      full: 'Three a day, and three tougher ones a week. They count by themselves while you shuffle, and each pays cash. Find them on the DAILY tab.' },
    { id: 'tips', icon: '🫙', name: 'TIP JARS', short: 'Tap a full jar to collect the tips.',
      full: `Each table's jar fills in ${TIPS.fillMs / 60_000} minutes with a share of what the casino makes. Tap it when it turns yellow. I'll wave when one is full.` },
  ],
  pit: [
    { id: 'jobs', icon: '🎯', name: 'PIT BOSS JOBS', short: 'Pick a job and beat the clock at a table.', full: '' },
    { id: 'boxes', icon: '🏆', name: 'REWARD BOXES', short: 'Win a box a job. 1 in 10 holds the JACKPOT.', full: '' },
    { id: 'charms', icon: '☘', name: 'LUCKY CHARMS', short: 'Found in boxes. They make a table pay more.', full: '' },
  ],
  casino: [
    { id: 'pay', icon: '💰', name: 'PAY TABLES', short: 'You decide which hands pay more.',
      full: 'You decide which hands pay more at each table. Sit down and press ☰ PAY TABLE under its name.' },
    { id: 'points', icon: '⚙', name: 'CUTS AND POINTS', short: 'Cut one hand\'s pay to raise another\'s.',
      full: `Slide a hand left and it pays ${PAY_STEP * 100}% less there, which gives you a point. Slide another right to spend points: ${PAY_STEP * 100}% more each.` },
    { id: 'keep', icon: '🛡', name: 'YOURS FOR GOOD', short: 'Tables keep your prices, even after a cash-out.',
      full: 'Change your prices any time. They stay with their table, even after a cash-out.' },
  ],
};
const MORE_SOON: Duty = {
  id: 'soon', icon: '⏱', name: 'MORE SOON', short: `More to come at Tables ${LESSONS.hot} and ${LESSONS.popularity}.`, full: '',
};

/** The manager who's talking, and what they say. An applicant wears their name. */
function speaker(role: StaffRole, words: string, badge: string | null = null): HTMLElement {
  return h('div', { class: 'fx-hire__body fx-hire__who' },
    staffPortrait(role),
    h('div', { class: 'fx-hire__copy' },
      badge ? h('div', { class: 'fx-staff__name' }, h('b', {}, STAFF_ROLES[role].title), h('span', {}, badge)) : null,
      h('p', {}, words)),
  );
}

const icon = (glyph: string): HTMLElement => h('span', { class: 'fx-staff__icon', aria: { hidden: 'true' } }, glyph);

/** What hiring them gets you, a line each. */
function dutyList(role: StaffRole): HTMLElement {
  const rows = role === 'floor' ? [...DUTIES.floor, MORE_SOON] : DUTIES[role];
  const box = tagBox('WHAT I DO', 'brass', h('ul', {}, ...rows.map((d) =>
    h('li', {}, icon(d.icon), h('div', {}, h('b', {}, d.name), h('span', {}, d.short))))));
  box.classList.add('fx-staff__list');
  return box;
}

/** The refresher: a button a duty, and the picked one's story under them. Every
 *  story takes the room of the longest, so picking one moves nothing. */
function dutyPicker(duties: Duty[], first: string): HTMLElement {
  const buttons = duties.map((d) => h('button', { class: 'fx-staff__tab', type: 'button', onClick: () => pick(d.id) }, icon(d.icon), d.name) as HTMLButtonElement);
  const stories = duties.map((d) => h('div', { class: 'fx-staff__story' },
    h('p', {}, d.full),
    d.go ? h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick: d.go.run }, d.go.label) : null));
  function pick(id: string): void {
    duties.forEach((d, i) => {
      buttons[i]!.setAttribute('aria-pressed', String(d.id === id));
      stories[i]!.classList.toggle('is-on', d.id === id);
    });
  }
  pick(first);
  return h('div', { class: 'fx-staff__picker' },
    h('div', { class: 'fx-staff__tabs' }, ...buttons),
    h('div', { class: 'fx-staff__stories' }, ...stories));
}

export function HireModal({ state, role, onClose }: Deps): HTMLElement {
  const def = STAFF_ROLES[role];
  engageVisitor(state);
  stepAside();
  const previousFocus = document.activeElement as HTMLElement | null;
  let decided = false;

  const backdrop = h('div', { class: 'fx-modal fx-hire fx-staff' });
  function close(): void {
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    if (!decided) releaseVisitor(state);
    previousFocus?.focus?.();
    onClose?.();
  }

  const titleId = `fx-hire-${role}`;
  const title = h('h2', { id: titleId }, 'JOB APPLICANT');
  const body = h('div', {});
  const foot = h('div', { class: 'fx-hire__foot' });
  const card = h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: titleId } },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '✎'),
      title,
    ),
    body,
    dutyList(role),
    foot,
  );

  // Step 1: the pitch.
  const hire = h('button', {
    class: 'fx-hire__yes', type: 'button',
    onClick: () => {
      decided = true;
      hireStaff(state, role);
      // The Floor Manager and Pit Boss show you around instead (once per browser).
      if (role === 'floor' && !Tutorial.hasSeenKey(FM_TOUR_FLAG_KEY)) { close(); startFloorManagerTour(state); return; }
      if (role === 'pit' && !Tutorial.hasSeenKey(PB_TOUR_FLAG_KEY)) { close(); startPitBossTour(state); return; }
      // So does the Casino Manager, at Table 1's pay table.
      if (role === 'casino' && !Tutorial.hasSeenKey(PAY_TOUR_FLAG_KEY)) { close(); startPayTableTour(state); return; }
      welcome();
    },
  }, `HIRE ${def.title.toUpperCase()}`) as HTMLButtonElement;
  body.append(speaker(role, role === 'casino' && metCasinoManager() ? PITCH_AGAIN : PITCH[role], 'FREE TO HIRE'));
  foot.append(hire);

  // Step 2: hired — how they work.
  function welcome(): void {
    title.textContent = `YOUR ${def.title.toUpperCase()}`;
    body.replaceChildren(speaker(role, role === 'floor'
        ? 'Right, here\'s how I work.'
        : role === 'pit'
          ? 'I\'ll be under the 52 FACTORIAL sign. Click me when you fancy a job.'
          : 'Good to be back, boss. Your pay tables are just how you left them.'));
    const ok = h('button', {
      class: 'fx-hire__yes', type: 'button',
      onClick: () => close(),
    }, 'GOT IT') as HTMLButtonElement;
    foot.replaceChildren(ok);
    if (role === 'pit') {
      state.events.emit('toast', { message: '🎯 NEW TAB · MANAGE — your Lucky Charms live here', variant: 'success' });
    }
    requestAnimationFrame(() => ok.focus({ preventScroll: true }));
  }

  backdrop.appendChild(card);
  // Before HIRE there's no way out: the applicant must be hired.
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop && decided) close(); });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    if (decided) close();
  };
  window.addEventListener('keydown', onKey);
  requestAnimationFrame(() => hire.focus());
  return backdrop;
}

/** What the Floor Manager teaches later, once he has. */
const LESSON_DUTY: Record<Lesson, Duty> = {
  hot: { id: 'hot', icon: '🔥', name: 'HOT TABLES', short: '',
    full: `Every few minutes I shout which table is hot. Sit down there within ${HOT.callMs / 1000} seconds and it pays ×${HOT.mult} for ${HOT.boostMs / 1000} seconds.` },
  popularity: { id: 'popularity', icon: '🎉', name: 'POPULARITY', short: '',
    full: `Shuffling fills the bar. When it's full it's RUSH HOUR: every table pays ×${1 + RUSH.bonus} for ${RUSH.durationMs / 1000} seconds.` },
  visitors: { id: 'visitors', icon: '🎩', name: 'VISITORS', short: '',
    full: 'Every few minutes a guest walks in with an offer. Click them to hear it: they don\'t wait long. Valet Parking in the Shop brings them sooner.' },
};

/**
 * StaffBriefModal — click a hired manager on the floor for a refresher on
 * everything they do (only the duties already taught; the rest are teased),
 * and a "right now" line: full jars, a live hot-table call.
 */
export function StaffBriefModal({ state, role, onGoTable, onClose }: {
  state: GameState;
  role: StaffRole;
  /** Jump straight to a table (e.g. the one with a full jar). */
  onGoTable?: (tableId: number) => void;
  onClose?: () => void;
}): HTMLElement {
  const def = STAFF_ROLES[role];
  const previousFocus = document.activeElement as HTMLElement | null;
  const backdrop = h('div', { class: 'fx-modal fx-hire fx-staff fx-brief' });
  let closed = false;
  function close(): void {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    previousFocus?.focus?.();
    onClose?.();
  }

  /** A story's button: close, then open that tab. */
  const open = (label: string, view: ViewId): Duty['go'] => ({ label, run: () => {
    close();
    document.dispatchEvent(new CustomEvent<TourEventDetail>(TOUR_EVENT, { detail: { view } }));
  } });
  const sit = (id: number): Duty['go'] => (onGoTable ? { label: `GO TO TABLE ${id}`, run: () => { close(); onGoTable(id); } } : undefined);

  let duties = DUTIES[role];
  let first = duties[0]!.id;
  const now: HTMLElement[] = [];
  if (role === 'floor') {
    // Right now: missions, the fullest jar, a hot call.
    const day = missionsDone(state.daily), week = missionsDone(state.weekly);
    now.push(h('li', {}, `📋 Missions: today ${day.done}/${day.total}, week ${week.done}/${week.total}`));
    const full = state.tables.filter((t) => tipsFull(t)).sort((a, b) => a.slot - b.slot);
    const best = [...state.tables].sort((a, b) => b.tipMs - a.tipMs)[0];
    if (full.length) {
      first = 'tips';
      now.push(h('li', {}, `🫙 ${full.length === 1 ? `Table ${full[0]!.id}'s tip jar is` : `${full.length} tip jars are`} full`));
    } else if (best) now.push(h('li', {}, `🫙 Fullest jar: Table ${best.id} at ${Math.floor(tipFill(best) * 100)}%`));
    const call = state.hotCall && state.hotCall.until > Date.now() ? state.hotCall : null;
    if (call) {
      first = 'hot';
      now.push(h('li', { class: 'is-hot' }, `🔥 Table ${call.tableId} is HOT! ${Math.ceil((call.until - Date.now()) / 1000)}s left to sit down`));
    }

    const go: Record<string, Duty['go']> = {
      missions: open('SEE MISSIONS', 'daily'),
      tips: full[0] ? sit(full[0].id) : undefined,
      hot: call ? sit(call.tableId) : undefined,
      popularity: open('SEE UPGRADES', 'shop'),
      visitors: open('OPEN THE SHOP', 'shop'),
    };
    duties = [...DUTIES.floor, ...LESSON_IDS.filter((l) => state.fmLessons[l]).map((l) => LESSON_DUTY[l])]
      .map((d) => ({ ...d, go: go[d.id] }));
    const next = LESSON_IDS.find((l) => !state.fmLessons[l]);
    if (next) duties.push({ ...MORE_SOON, full: state.tables.length < LESSONS[next]
      ? `I'll have more to show you at Table ${LESSONS[next]}.`
      : 'I\'ll have more to show you soon. Keep shuffling.' });
  }
  const nowBox = now.length ? tagBox('RIGHT NOW', 'green', h('ul', {}, ...now)) : null;
  nowBox?.classList.add('fx-staff__now');

  const ok = h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => close() }, 'THANKS') as HTMLButtonElement;
  const foot = h('div', { class: 'fx-hire__foot' });
  if (role === 'casino') {
    foot.append(h('button', {
      class: 'fx-modal__cancel fx-hire__no', type: 'button',
      onClick: () => { close(); startPayTableTour(state, true); },
    }, 'SHOW ME AGAIN'));
  }
  foot.append(ok);

  const titleId = `fx-brief-${role}`;
  backdrop.appendChild(h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: titleId } },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, role === 'floor' ? '📋' : '⚙'),
      h('h2', { id: titleId }, `YOUR ${def.title.toUpperCase()}`),
    ),
    speaker(role, role === 'floor' ? 'Need a refresher, boss? Pick what you\'d like to hear about.' : 'Books are balanced, boss. What would you like to hear about?'),
    nowBox,
    dutyPicker(duties, first),
    foot,
  ));
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey);
  requestAnimationFrame(() => ok.focus({ preventScroll: true }));
  return backdrop;
}
