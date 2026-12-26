/**
 * HireModal — a job applicant asks to be your Floor / Casino Manager.
 *
 *   HIRE      → they join the staff and walk to their post on the floor,
 *               then the window shows how they work (GOT IT closes it)
 *   There's no way to turn an applicant down (Dec 2026, the person's ask):
 *   no NOT NOW, and Esc / backdrop don't close the pitch. Applicants also
 *   wait on the floor until they're hired (visitors.ts).
 *
 *   Floor Manager (2 tables): missions, tip jars, popularity and Rush Hour. Later he teaches hot
 *     tables (3 tables) and visitors (4 tables) — FMLessonModal below.
 *   Pit Boss (6 tables): Hand Upgrades, challenges, Lucky Charms, the table ×2 payouts.
 *   Casino Manager (10 tables): opens pay tables for good, and walks you
 *     through one (PayTableTour).
 *
 * StaffBriefModal (bottom): click a hired manager on the floor and they go
 * over everything they do again — plus what's happening right now.
 */
import type { GameState } from '../game/state';
import {
  STAFF_ROLES, engageVisitor, releaseVisitor, hireStaff, introVisitor, type StaffRole,
} from '../game/visitors';
import { HOT, LESSONS, tipsFull, tipCap, hotTablesOn, type Lesson } from '../game/floorManager';
import { RUSH } from '../game/rushHour';
import { LUCKY_SLOTS } from '../game/challenges';
import { h } from '../utils/dom';
import { stepAside } from './helpFirst';
import { tagBox } from './tagBox';
import { PAY_STEP } from '../game/payTables';
import { Tutorial, FM_TOUR_FLAG_KEY, PB_TOUR_FLAG_KEY, PAY_TOUR_FLAG_KEY } from './Tutorial';
import { startFloorManagerTour, startPitBossTour } from './StaffTours';
import { startPayTableTour } from './PayTableTour';

interface Deps {
  state: GameState;
  role: StaffRole;
  onClose?: () => void;
}

const PITCH: Record<StaffRole, string> = {
  floor: '"Evening, boss. Two tables already? Then you need someone on the floor. I\'ll set you goals and look after the tips, and there\'s more I can do as the place grows."',
  pit: '"Six tables and nobody keeping the players on their toes? I run challenges, boss. Beat one and you get a reward box, and inside are Lucky Charms for your tables. I\'ll open up the ×2 payouts, and teach every hand to pay more the more you land it."',
  casino: '"Ten tables. That\'s not a room any more, that\'s a casino, and a casino needs someone running the books. Hire me and you\'ll set the prices at every table."',
};

/** What each manager does, as [heading, text] pairs. */
function duties(role: StaffRole): [string, string][] {
  if (role === 'floor') {
    return [
      ['MISSIONS', 'I\'ll hand you three daily missions and three tougher weekly ones; they show next to the floor. Finish one for a cash bonus.'],
      ['TIP JARS', `Every table gets a tip jar. A share of each shuffle's value drops into it, on top of your payout. Busier tables fill their jars faster. Sit at the table and tap TIP JAR to collect. When a jar is full I'll walk over and wave so you know.`],
      ['POPULARITY', `Keep shuffling and the popularity meter fills. When it's full it's RUSH HOUR: a crowd pours in and every table pays ×${1 + RUSH.bonus} for ${RUSH.durationMs / 1000} seconds. Three new Shop upgrades make it even better.`],
      ['MORE SOON', `At ${LESSONS.hot} tables I'll start calling hot tables, and at ${LESSONS.visitors} the guests start coming. I'll tell you all about it then.`],
    ];
  }
  if (role === 'pit') {
    return [
      ['CHALLENGES', 'Click me and I\'ll offer three challenges, each on one of your tables. Pick one and I\'ll walk over and start the clock.'],
      ['REWARD BOXES', 'Beat the challenge in time and you win a reward box. Open it and it spins out a Lucky Charm, or 1 time in 10 the JACKPOT. The jackpot builds from 5% of every shuffle and shows on the top-left board.'],
      ['×2 PAYOUTS', 'Hiring me unlocks the table ×2 upgrades: Flush, Straight or Full House ×2, one per table, all the same price. Pick the hand that table scores most.'],
      ['HAND UPGRADES', 'While I\'m here, every hand you land fills its own bar. Each full bar is a new tier, and that hand pays more on every table. See them in the UPGRADES tab.'],
      ['LUCKY CHARMS', `Each charm makes one hand or one suit pay more, like "Straights +20%". Put them on your tables in the MANAGE tab, ${LUCKY_SLOTS} per table (more slots in the Shop). They multiply with a table's ×2, so a Flush ×2 table loves Flush charms.`],
    ];
  }
  return [
    ['PAY TABLES', 'Every table has its own pay table: sit down and press ☰ PAY TABLE under its name. You decide which hands pay more there.'],
    ['CUTS AND POINTS', `Cut a hand and it pays ${PAY_STEP * 100}% less at that table, which gives you a point. Each point adds ${PAY_STEP * 100}% to another hand there, and points stack.`],
    ['YOURS FOR GOOD', 'Change your prices any time. They stay when you cash out: buy a table again and it opens with the same ones.'],
  ];
}

/** One tagged box per duty, with an optional RIGHT NOW box first. */
function dutyBoxes(rows: [string, string][], now: HTMLElement[] = []): HTMLElement {
  const nowBox = now.length ? tagBox('RIGHT NOW', 'green', h('ul', {}, ...now)) : null;
  nowBox?.classList.add('is-wide');
  return h('div', { class: 'fx-duties' }, nowBox, ...rows.map(([k, v]) => tagBox(k, 'brass', h('p', {}, v))));
}

export function HireModal({ state, role, onClose }: Deps): HTMLElement {
  const def = STAFF_ROLES[role];
  engageVisitor(state);
  stepAside();
  const previousFocus = document.activeElement as HTMLElement | null;
  let decided = false;

  const backdrop = h('div', { class: 'fx-modal fx-hire' });
  function close(): void {
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    if (!decided) releaseVisitor(state);
    previousFocus?.focus?.();
    onClose?.();
  }

  const titleId = `fx-hire-${role}`;
  const title = h('h2', { id: titleId }, `JOB APPLICANT · ${def.title.toUpperCase()}`);
  const body = h('div', { class: 'fx-hire__body' });
  const foot = h('div', { class: 'fx-hire__foot' });
  const card = h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: titleId } },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '✎'),
      title,
    ),
    body,
    dutyBoxes(duties(role)),
    foot,
  );

  const badge = (): HTMLElement => h('div', { class: `fx-hire__badge fx-hire__badge--${role}`, aria: { hidden: 'true' } },
    h('b', {}, role === 'floor' ? 'FM' : role === 'pit' ? 'PB' : 'CM'),
    h('span', {}, def.post === 'left' ? 'TOP-LEFT POST' : def.post === 'centre' ? 'UNDER THE SIGN' : 'TOP-RIGHT POST'));

  // Step 1: the pitch.
  const hire = h('button', {
    class: 'fx-hire__yes', type: 'button',
    onClick: () => {
      decided = true;
      hireStaff(state, role);
      // The Floor Manager and Pit Boss show you around instead (once per browser).
      if (role === 'floor' && !Tutorial.hasSeenKey(FM_TOUR_FLAG_KEY)) { close(); startFloorManagerTour(); return; }
      if (role === 'pit' && !Tutorial.hasSeenKey(PB_TOUR_FLAG_KEY)) { close(); startPitBossTour(); return; }
      // So does the Casino Manager, at Table 1's pay table.
      if (role === 'casino' && !Tutorial.hasSeenKey(PAY_TOUR_FLAG_KEY)) { close(); startPayTableTour(state); return; }
      welcome();
    },
  }, `HIRE ${def.title.toUpperCase()}`) as HTMLButtonElement;
  body.append(badge(), h('div', { class: 'fx-hire__copy' },
    h('p', {}, PITCH[role]),
    h('dl', { class: 'fx-hire__facts' },
      h('dt', {}, 'ROLE'), h('dd', {}, def.title),
      h('dt', {}, 'WAGE'), h('dd', {}, 'Free'),
    ),
  ));
  foot.append(hire);

  // Step 2: hired — how they work.
  function welcome(): void {
    title.textContent = `YOUR ${def.title.toUpperCase()}`;
    body.replaceChildren(badge(), h('div', { class: 'fx-hire__copy' },
      h('p', {}, role === 'floor'
        ? '"Right, here\'s how I work."'
        : role === 'pit'
          ? '"I\'ll be under the 52 CLUB sign. Come and see me when you fancy a challenge. Your charms live in the new MANAGE tab."'
          : '"Good to be back, boss. Your pay tables are just how you left them."'),
    ));
    const ok = h('button', {
      class: 'fx-hire__yes', type: 'button',
      onClick: () => close(),
    }, 'GOT IT') as HTMLButtonElement;
    foot.replaceChildren(ok);
    if (role === 'pit') {
      state.events.emit('toast', { message: '🎯 NEW TAB · MANAGE — your Lucky Charms live here', variant: 'success' });
    }
    requestAnimationFrame(() => ok.focus());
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

/**
 * FMLessonModal — the Floor Manager teaches a new duty as the floor grows:
 *   hot     (3 tables)  "TABLE N IS HOT!" calls start
 *   visitors (4 tables) random guests start; GOT IT walks the first one in
 * GOT IT (or Esc) marks the lesson heard, which switches the feature on.
 */
export function FMLessonModal({ state, lesson, onClose }: { state: GameState; lesson: Lesson; onClose?: () => void }): HTMLElement {
  const previousFocus = document.activeElement as HTMLElement | null;
  const copy: Record<Lesson, { quote: string; head: string; text: string }> = {
    hot: {
      quote: `"${LESSONS.hot} tables now, boss! Busy enough that some tables run hot. I'll call them out for you."`,
      head: 'HOT TABLES',
      text: `Every few minutes I'll shout "TABLE N IS HOT!" and that table lights up on the floor. Sit down at it within ${HOT.callMs / 1000} seconds and it pays ×${HOT.mult} for ${HOT.boostMs / 1000} seconds.`,
    },
    visitors: {
      quote: `"${LESSONS.visitors} tables. Word's getting around town, so we'll start getting guests. In fact, here comes the first one now."`,
      head: 'VISITORS',
      text: 'Every few minutes a guest walks in: a High Roller, the Cash Prize host and others. Click them (or the "IS HERE" sign) to hear their offer. They don\'t wait around for long. Valet Parking in the Shop brings them sooner.',
    },
  };
  const c = copy[lesson];
  stepAside();
  const backdrop = h('div', { class: 'fx-modal fx-hire fx-lesson' });
  let closed = false;
  function close(): void {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    state.fmLessons[lesson] = true;
    state.markChanged();
    if (lesson === 'visitors' && introVisitor(state)) {
      state.events.emit('toast', { message: '🎩 A GUEST HAS ARRIVED · click them on the floor to hear their offer', variant: 'info' });
    }
    previousFocus?.focus?.();
    onClose?.();
  }
  const ok = h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => close() }, 'GOT IT') as HTMLButtonElement;
  const titleId = `fx-lesson-${lesson}`;
  backdrop.appendChild(h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: titleId } },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, lesson === 'hot' ? '🔥' : '🎩'),
      h('h2', { id: titleId }, `FLOOR MANAGER · NEW: ${c.head}`),
    ),
    h('div', { class: 'fx-hire__body' },
      h('div', { class: 'fx-hire__badge fx-hire__badge--floor', aria: { hidden: 'true' } }, h('b', {}, 'FM'), h('span', {}, 'NEW DUTY')),
      h('div', { class: 'fx-hire__copy' },
        h('p', {}, c.quote),
      ),
    ),
    dutyBoxes([[c.head, c.text]]),
    h('div', { class: 'fx-hire__foot' }, ok),
  ));
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey);
  requestAnimationFrame(() => ok.focus());
  return backdrop;
}

/** Duties the Floor Manager teaches in a lesson, reused by the briefing. */
const LESSON_DUTY: Record<Lesson, [string, string]> = {
  hot: ['HOT TABLES', `Every few minutes I shout "TABLE N IS HOT!" and that table lights up on the floor. Sit down at it within ${HOT.callMs / 1000} seconds and it pays ×${HOT.mult} for ${HOT.boostMs / 1000} seconds.`],
  visitors: ['VISITORS', 'Every few minutes a guest walks in: a High Roller, the Shuffler, the Cash Prize host and others, each with their own offer. Click them (or the "IS HERE" sign) to hear them out. They don\'t wait around for long. Valet Parking in the Shop brings them sooner.'],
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
  const backdrop = h('div', { class: 'fx-modal fx-hire fx-brief' });
  let closed = false;
  function close(): void {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    previousFocus?.focus?.();
    onClose?.();
  }

  let rows: [string, string][];
  let quote: string;
  const now: HTMLElement[] = [];
  let goTable: number | null = null;
  if (role === 'floor') {
    quote = '"Need a refresher, boss? Here\'s everything I look after."';
    const base = duties('floor').filter(([k]) => k !== 'MORE SOON');
    rows = [...base];
    const later: string[] = [];
    for (const l of ['hot', 'visitors'] as Lesson[]) {
      if (state.fmLessons[l]) rows.push(LESSON_DUTY[l]);
      else later.push(l === 'hot' ? `hot tables at ${LESSONS.hot} tables` : `visitors at ${LESSONS.visitors} tables`);
    }
    if (later.length) rows.push(['COMING UP', `I'll teach you ${later.join(', then ')}.`]);

    // Right now: full jars, fullest jar, hot call.
    const full = state.tables.filter((t) => tipsFull(t, state));
    if (full.length) {
      goTable = full.sort((a, b) => a.slot - b.slot)[0]!.id;
      now.push(h('li', {}, `🫙 ${full.length === 1 ? `Table ${full[0]!.id}'s tip jar is` : `${full.length} tip jars are`} full.`));
    } else if (state.tables.length) {
      const best = [...state.tables].sort((a, b) => b.tips - a.tips)[0]!;
      const pct = Math.floor((best.tips / tipCap(best, state)) * 100);
      now.push(h('li', {}, `🫙 Fullest jar: Table ${best.id} at ${pct}%.`));
    }
    const call = state.hotCall;
    if (call && call.until > Date.now()) {
      const secs = Math.ceil((call.until - Date.now()) / 1000);
      now.push(h('li', { class: 'is-hot' }, `🔥 Table ${call.tableId} is HOT! ${secs}s left to sit down.`));
      goTable = call.tableId;
    } else if (hotTablesOn(state)) {
      now.push(h('li', {}, '🔥 No hot table right now. Keep an ear out.'));
    }
  } else {
    quote = '"Books are balanced, boss. Here\'s what I look after."';
    rows = duties('casino');
  }

  const ok = h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => close() }, 'THANKS') as HTMLButtonElement;
  const foot = h('div', { class: 'fx-hire__foot' });
  if (goTable !== null && onGoTable) {
    const id = goTable;
    foot.append(h('button', {
      class: 'fx-modal__cancel fx-hire__no', type: 'button',
      onClick: () => { close(); onGoTable(id); },
    }, `GO TO TABLE ${id}`));
  }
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
    h('div', { class: 'fx-hire__body' },
      h('div', { class: `fx-hire__badge fx-hire__badge--${role}`, aria: { hidden: 'true' } },
        h('b', {}, role === 'floor' ? 'FM' : role === 'pit' ? 'PB' : 'CM'), h('span', {}, 'ON DUTY')),
      h('div', { class: 'fx-hire__copy' },
        h('p', {}, quote),
      ),
    ),
    dutyBoxes(rows, now),
    foot,
  ));
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey);
  requestAnimationFrame(() => ok.focus());
  return backdrop;
}
