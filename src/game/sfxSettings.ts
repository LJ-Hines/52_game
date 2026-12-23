/**
 * Sound effect settings (Stats > Sound): one switch for the lot, one per
 * sound, and a volume. Kept per device, like the music's (music.ts).
 *
 * Every sound the game makes is listed in SFX_GROUPS. TypeScript complains
 * here if a cue is added to cues.ts without a place in the list.
 */
import { CUES, type CueId } from './cues';

/** The small, frequent sounds made directly in gameAudio.ts. */
export type BlipId = 'shuffle' | 'autoShuffle' | 'cash' | 'buy' | 'boxSpin' | 'betSpin' | 'betWin' | 'betLose';
export type SfxId = CueId | BlipId;

type GroupId = 'play' | 'goals' | 'floor';
/** Three boxes of about a dozen: each is one page on a phone. */
export const SFX_GROUPS: { id: GroupId; title: string }[] = [
  { id: 'play', title: 'SHUFFLES & HANDS' },
  { id: 'goals', title: 'GOALS & SHOP' },
  { id: 'floor', title: 'FLOOR & PRIZES' },
];

/** Which box each sound is listed in, in order, and its name where the cue's
 *  own won't do. */
const LIST: Record<SfxId, [GroupId, string?]> = {
  shuffle: ['play', 'Shuffle button'],
  autoShuffle: ['play', 'Auto-Shuffle'],
  cash: ['play', 'Cash payouts'],
  tips: ['play'],
  handUp: ['play'],
  rareHand: ['play', 'New straight flush'],
  royal: ['play'],
  party: ['play', 'Parties and recaps'],
  welcome: ['play'],
  cashout: ['play'],

  achievement: ['goals'],
  step: ['goals'],
  mission: ['goals', 'Daily mission'],
  weekly: ['goals', 'Weekly mission'],
  challengeStart: ['goals'],
  challengeWin: ['goals'],
  challengeFail: ['goals'],
  buy: ['goals', 'Buying something'],
  unlock: ['goals'],
  table: ['goals'],
  tableUp: ['goals'],
  hired: ['goals'],

  visitor: ['floor'],
  warm: ['floor', 'Popularity rising'],
  rushStart: ['floor'],
  rushEnd: ['floor'],
  hotCall: ['floor'],
  hotClaim: ['floor'],
  betSpin: ['floor', 'Coin flip and wheel'],
  betWin: ['floor', 'Bet won'],
  betLose: ['floor', 'Bet lost'],
  boxSpin: ['floor', 'Reward box spin'],
  charm: ['floor', 'Charm won'],
  charmBig: ['floor', 'Rare charm won'],
  jackpot: ['floor'],
};
export const SFX_IDS = Object.keys(LIST) as SfxId[];
export const sfxInGroup = (g: GroupId): SfxId[] => SFX_IDS.filter((id) => LIST[id][0] === g);
export const sfxName = (id: SfxId): string => LIST[id][1] ?? CUES[id as CueId].name;

const ON_KEY = '52game:sfx';
/** Ids switched OFF, so a sound added later starts switched on. */
const SKIP_KEY = '52game:sfx-skip';
const VOLUME_KEY = '52game:sfx-volume';
const DEFAULT_VOLUME = 50;

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* storage blocked */ }
}
function clampVolume(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : DEFAULT_VOLUME;
}

let on = read(ON_KEY) !== '0';
const skipped = new Set((read(SKIP_KEY) ?? '').split(',').filter((id): id is SfxId => id in LIST));
let volume = clampVolume(Number(read(VOLUME_KEY) ?? DEFAULT_VOLUME));

const listeners = new Set<() => void>();
export function onSfxChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** Save, then tell the settings page and the player. */
function changed(): void {
  write(ON_KEY, on ? '1' : '0');
  write(SKIP_KEY, [...skipped].join(','));
  write(VOLUME_KEY, String(volume));
  for (const fn of listeners) fn();
}

const allOff = (): boolean => SFX_IDS.every((id) => skipped.has(id));

/** The main switch. */
export const isSfxEnabled = (): boolean => on;
/** This sound's own switch, whatever the main one says. */
export const isSfxTicked = (id: SfxId): boolean => !skipped.has(id);
/** Whether this sound should be heard. */
export const isSfxOn = (id: SfxId): boolean => on && !skipped.has(id);
export const getSfxVolume = (): number => volume;

export function setSfxEnabled(next: boolean): void {
  on = next;
  // Switching on with nothing ticked would be silence: tick everything.
  if (on && allOff()) skipped.clear();
  changed();
}

export function setSfxTicked(id: SfxId, next: boolean): void {
  const wasAllOff = allOff();
  if (next) skipped.delete(id); else skipped.add(id);
  if (allOff()) on = false;
  else if (wasAllOff) on = true;
  changed();
}

/** Tick or untick every sound at once. */
export function setAllSfx(next: boolean): void {
  skipped.clear();
  if (!next) for (const id of SFX_IDS) skipped.add(id);
  on = next;
  changed();
}

export function setSfxVolume(next: number): void {
  volume = clampVolume(next);
  changed();
}

/** Loudness multiplier: 1 at the default, 2 at full. Any more and the big
 *  party sounds would clip. */
export const sfxLevel = (): number => volume / DEFAULT_VOLUME;
