/**
 * Rush Hour — a crowd that rewards keeping the game open.
 *
 *   While the game is open and on screen, a POPULARITY meter on the casino's
 *   back wall fills (RUSH.buildMs of open time to fill it). When it's full,
 *   Rush Hour starts: a crowd floods in through the entrance, gathers round
 *   every table, and every table pays ×(1 + bonus) for RUSH.durationMs.
 *   Then the crowd heads home and the meter starts filling again.
 *
 *   The meter only grows for RUSH.shuffleWindowMs after the last shuffle, by
 *   hand or by Auto-Shuffle. Each shuffle restarts that window (it doesn't
 *   stack); once it runs out the meter holds where it is until the next one.
 *
 *   The meter only fills while the tab is visible (never offline), and it
 *   doesn't fill during a rush. It's kept in the save, so a reload carries
 *   on where it left off.
 *
 *   The Floor Manager opens it at RUSH.tables tables: until then the meter
 *   is locked and its upgrades can't be bought (see rushUnlocked).
 *
 *   Three Shop upgrades tune it (bought with cash, reset on cash-out like
 *   the rest of the shop): a bigger bonus, a longer rush, and a faster meter.
 *   The Skeleton Crew challenge's reward adds to the rush length for good.
 *
 * DOM-free: the floor draws the meter and the crowd, main.ts ticks it.
 */
import type { GameState } from './state';

export const RUSH = {
  /** Tables open before the Floor Manager starts it. */
  tables: 4,
  /** Open time to fill the popularity meter. */
  buildMs: 5 * 60_000,
  /** How long a rush lasts. */
  durationMs: 30_000,
  /** Every table pays ×(1 + bonus) during a rush. */
  bonus: 0.5,
  /** The meter keeps growing this long after the last shuffle. */
  shuffleWindowMs: 20_000,
  /** Meter fills (%) where the flames on it catch a little higher. */
  warmAt: [50, 80],
  /** Ticks further apart than this (a stalled tab) only count this much. */
  maxTickMs: 2_000,
};

export type RushUpgradeId = 'boost' | 'length' | 'buzz';

export interface RushUpgradeDef {
  id: RushUpgradeId;
  name: string;
  icon: string;
  desc: string;
  max: number;
  /** Price of level n+1 = base × growth^n. */
  base: number;
  growth: number;
}

/** Prices (docs v23): the first levels cost about a minute or two of pay when
 *  popularity starts (at 4 tables), the second and third come in reach at tables
 *  5 to 7, the last two in later runs. */
export const RUSH_UPGRADES: Record<RushUpgradeId, RushUpgradeDef> = {
  boost: {
    id: 'boost', name: 'Crowd Pleaser', icon: '♪', max: 5, base: 1_000_000, growth: 5,
    desc: 'Free drinks for the crowd. Every table pays more during Rush Hour.',
  },
  length: {
    id: 'length', name: 'Late License', icon: '◷', max: 5, base: 750_000, growth: 5,
    desc: 'Stay open later. Rush Hour lasts longer.',
  },
  buzz: {
    id: 'buzz', name: 'Word of Mouth', icon: '✉', max: 5, base: 1_500_000, growth: 5,
    desc: 'People talk. The popularity meter fills faster.',
  },
};
export const RUSH_UPGRADE_IDS: RushUpgradeId[] = ['boost', 'length', 'buzz'];

/** Per level: +0.25 bonus, +6 s, −30 s of meter. */
export const RUSH_PER_LEVEL = { boost: 0.25, length: 6_000, buzz: 30_000 };

export interface RushState {
  /** Open time banked toward the next rush (ms). */
  meterMs: number;
  /** Current/last rush: wall-clock start and end (0 = none yet). */
  startedAt: number;
  until: number;
  /** Rushes so far (lifetime). */
  count: number;
  /** Shop levels (run-scoped). */
  levels: Record<RushUpgradeId, number>;
}

export function emptyRush(): RushState {
  return { meterMs: 0, startedAt: 0, until: 0, count: 0, levels: { boost: 0, length: 0, buzz: 0 } };
}

export function loadRush(raw: unknown): RushState {
  const out = emptyRush();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Partial<RushState>;
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  out.meterMs = num(r.meterMs);
  out.startedAt = num(r.startedAt);
  out.until = num(r.until);
  out.count = Math.floor(num(r.count));
  for (const id of RUSH_UPGRADE_IDS) {
    out.levels[id] = Math.max(0, Math.min(RUSH_UPGRADES[id].max, Math.floor(num(r.levels?.[id]))));
  }
  return out;
}

/** Extra Rush Hour length from beaten Skeleton Crew challenge tiers (set by
 *  trials.ts so this module doesn't import it). */
let extraLengthMs: (s: GameState) => number = () => 0;
export function setRushLengthBonus(fn: (s: GameState) => number): void { extraLengthMs = fn; }

/** What the talents do to it (set by talentFx.ts, so this module imports nothing that leads back here). */
export interface RushTalents {
  /** How many times as fast the meter fills. */
  faster: (s: GameState) => number;
  /** Open House: this share of the bonus is always on and there are no rushes. 0: it isn't. */
  openShare: (s: GameState) => number;
  /** Is this rush followed by another? */
  encore: (s: GameState) => boolean;
  started: (s: GameState) => void;
}
let talents: RushTalents = { faster: () => 1, openShare: () => 0, encore: () => false, started: () => {} };
export function setRushTalents(t: RushTalents): void { talents = t; }
/** Open House is on: no meter, a smaller bonus all the time. */
export const openHouse = (s: GameState): boolean => talents.openShare(s) > 0 && rushUnlocked(s);
/** What Open House pays, e.g. 1.375. */
export const openHouseMult = (s: GameState): number => 1 + rushBonus(s) * talents.openShare(s);

export function rushBonus(s: GameState): number {
  return RUSH.bonus + RUSH_PER_LEVEL.boost * s.rush.levels.boost;
}
export function rushDurationMs(s: GameState): number {
  return RUSH.durationMs + RUSH_PER_LEVEL.length * s.rush.levels.length + extraLengthMs(s);
}
export function rushBuildMs(s: GameState): number {
  return (RUSH.buildMs - RUSH_PER_LEVEL.buzz * s.rush.levels.buzz) / talents.faster(s);
}

/** Popularity starts once the Floor Manager has taught it, at RUSH.tables
 *  tables, so a cash-out locks it until the floor is that big again. Saves
 *  from before that rule that already paid for an upgrade keep it running. */
export function rushUnlocked(s: GameState): boolean {
  return (s.staff.floor && s.fmLessons.popularity && s.tables.length >= RUSH.tables) || RUSH_UPGRADE_IDS.some((id) => s.rush.levels[id] > 0);
}

export function rushActive(s: GameState, now = Date.now()): boolean {
  return s.rush.until > now && s.rush.startedAt <= now;
}
/** Meter fill, 0–1 (1 while a rush is on). */
export function rushMeter(s: GameState, now = Date.now()): number {
  if (rushActive(s, now)) return 1;
  return Math.max(0, Math.min(1, s.rush.meterMs / rushBuildMs(s)));
}

/** Payout multiplier every table gets from a running rush. */
export function rushMult(s: GameState, now = Date.now()): number {
  return rushActive(s, now) ? 1 + rushBonus(s) : openHouse(s) ? openHouseMult(s) : 1;
}

export function rushUpgradeCost(id: RushUpgradeId, level: number): number {
  const d = RUSH_UPGRADES[id];
  return Math.round(d.base * Math.pow(d.growth, level));
}

let lastTick = 0;
/** When any table last shuffled, by hand or automatically (not saved: after
 *  a reload the meter waits for the first shuffle). */
let lastShuffleAt = 0;
/** The meter was growing at the last tick. */
let wasGrowing = false;

/** Every shuffle calls this: the meter may grow for another full window. */
export function noteRushShuffle(now = Date.now()): void { lastShuffleAt = now; }

/** Is the popularity meter growing, i.e. was there a shuffle recently? */
export function rushGrowing(now = Date.now()): boolean {
  return now < lastShuffleAt + RUSH.shuffleWindowMs;
}

/** startedAt of the last rush whose end has been announced. */
let endedFor = 0;

/** Start a rush right now (also used by the dev panel). */
export function startRush(s: GameState, now = Date.now()): void {
  s.rush.meterMs = 0;
  s.rush.startedAt = now;
  s.rush.until = now + rushDurationMs(s);
  s.rush.count += 1;
  const x = (1 + rushBonus(s)).toFixed(2).replace(/\.?0+$/, '');
  s.events.emit('toast', {
    message: `🎉 RUSH HOUR! The crowd pours in · every table pays ×${x} for ${Math.round(rushDurationMs(s) / 1000)}s`,
    variant: 'success',
  });
  s.events.emit('rushHour', { phase: 'start' });
  talents.started(s);
  s.markChanged();
}

/**
 * Advance the meter and end a finished rush. Call about once a second with
 * `visible` = the game is on screen. Only visible time within the window
 * after the last shuffle fills the meter.
 */
export function tickRush(s: GameState, now = Date.now(), visible = true): void {
  const dt = lastTick ? Math.max(0, Math.min(RUSH.maxTickMs, now - lastTick)) : 0;
  lastTick = now;
  const r = s.rush;
  if (rushActive(s, now)) { s.markChanged(); return; }
  if (r.until && endedFor !== r.startedAt) {
    endedFor = r.startedAt;
    // (A rush that ended while the game was closed just ends quietly.)
    if (now - r.until < 10_000) {
      if (!openHouse(s) && rushUnlocked(s) && talents.encore(s)) {
        s.events.emit('toast', { message: '♪ ENCORE! The crowd wants more', variant: 'success' });
        startRush(s, now);
        return;
      }
      s.events.emit('rushHour', { phase: 'end' });
      s.events.emit('toast', { message: 'The Rush Hour crowd heads home. Keep shuffling to build popularity again.', variant: 'info' });
    }
    s.markChanged();
  }
  if (!rushUnlocked(s) || openHouse(s)) return;
  const growing = rushGrowing(now);
  if (growing !== wasGrowing) { wasGrowing = growing; s.markChanged(); }
  // The part of this tick that fell inside the window.
  const grow = Math.min(dt, lastShuffleAt + RUSH.shuffleWindowMs - (now - dt));
  if (!visible || grow <= 0) return;
  const before = Math.floor(rushMeter(s, now) * 100);
  r.meterMs += grow;
  if (r.meterMs >= rushBuildMs(s)) { startRush(s, now); return; }
  const after = Math.floor(rushMeter(s, now) * 100);
  if (after === before) return;
  if (RUSH.warmAt.some((p) => before < p && after >= p)) s.events.emit('rushHour', { phase: 'warm' });
  s.markChanged();
}
