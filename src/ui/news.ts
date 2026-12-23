/**
 * News — turns the moments that make a sound into a bubble (NewsBubble.ts)
 * saying what happened, which leads to where it happened.
 *
 * Only for things that happen TO the player. What they just did themselves
 * (bought a deck, sat down, gave up) needs no telling, and nor do moments
 * with a party or pop-up of their own.
 */
import { tableUpgradesOpen } from '../game/angelPrestige';
import { ACHIEVEMENTS } from '../game/achievements';
import { cue, hushed } from '../game/gameAudio';
import { currentGuideStep, type GuideView } from '../game/guide';
import { decodeHand } from '../game/handCollection';
import { getRowDef } from '../game/handUpgrades';
import { rewardText, trialReward } from '../game/mysteries';
import { popupOn, onPopupChange } from '../game/popups';
import type { Purchases } from '../game/purchase';
import { rushBonus, rushDurationMs } from '../game/rushHour';
import { HOT } from '../game/floorManager';
import type { GameState } from '../game/state';
import { TABLE_DECK_COUNT } from '../game/tables';
import { TRIALS, roman } from '../game/trials';
import { VISITOR_NAMES, applicantRole } from '../game/visitors';
import { SUIT_SYMBOL } from '../core/types';
import { formatMoney } from '../utils/format';
import { NewsBubble, type Destination, type News } from './NewsBubble';
import { cashShelves } from './shopItems';

const card = (id: string): string => `.fx-prod[data-id="${id}"]`;

/** The shop item each guided step is about, and (for the ones that are a
 *  single purchase) whether its bar is simply cash saved towards it. */
function stepItem(id: string): { item: string; saving: boolean } | null {
  if (id === 'deck_2') return { item: 'line', saving: true };
  if (id === 'lc_1' || id === 'decks_10') return { item: 'line', saving: false };
  if (id === 'chain') return { item: 'combo', saving: true };
  if (id === 'auto') return { item: 'auto', saving: true };
  if (id === 'doubler') return { item: 'full_house', saving: true };
  if (id.startsWith('mh_')) return { item: 'multi', saving: true };
  if (id.startsWith('speed_')) return { item: 'speed', saving: true };
  if (id.startsWith('table_')) return { item: 'table', saving: true };
  return null;
}

function stepDestination(state: GameState, step: GuideView): Destination {
  if (step.link === 'achievements') return { view: 'achievements', find: card('shuffle_master') };
  if (step.link !== 'shop') return { view: 'game', table: null, find: '.fx-goal' };
  const item = stepItem(step.id)?.item;
  const table = state.tables[step.id === 'mh_t2' ? 1 : 0];
  const perTable = item === 'line' || item === 'multi' || item === 'full_house';
  return { view: 'shop', ...(item ? { find: card(item) } : {}), ...(perTable && table ? { shopTable: table.id } : {}) };
}

/** Must have been saving this long for "you can afford it" to be news. */
const SAVING_MS = 5000;
/** Hand Upgrades level up all the time later on; don't mention each one. */
const HAND_UP_GAP_MS = 45_000;

export function attachNews(state: GameState, purchases: Purchases, onGo: (to: Destination) => void): () => void {
  const bubble = new NewsBubble(onGo);
  const say = (n: News): void => { if (popupOn('news') && !hushed()) bubble.add(n); };
  const { events } = state;
  const offs: (() => void)[] = [onPopupChange(() => { if (!popupOn('news')) bubble.clear(); })];

  offs.push(events.on('achievement', ({ id, tier }) => {
    const def = ACHIEVEMENTS[id];
    if (!def) return;
    say({
      tag: 'ACHIEVEMENT', tone: 'gold', icon: def.emblem ?? '★', rank: 3, go: 'TROPHIES',
      text: def.tiers.length > 1 ? `${def.name} ${roman(tier)}` : def.name,
      sub: rewardText(state, def, tier),
      to: { view: 'achievements', find: card(id) },
    });
  }));

  offs.push(events.on('dailyComplete', ({ id, reward, kind = 'daily' }) => {
    const set = kind === 'weekly' ? state.weekly : state.daily;
    say({
      tag: kind === 'weekly' ? 'WEEKLY MISSION DONE' : 'MISSION DONE', tone: kind === 'weekly' ? 'plum' : 'green',
      icon: '✓', rank: 3, go: 'MISSIONS',
      text: set.objectives.find((o) => o.id === id)?.label ?? 'Mission complete',
      sub: `+${formatMoney(reward)}`,
      to: { view: 'game', table: null, find: `.fx-msn__set--${kind} .fx-msn__row[data-id="${id}"]` },
    });
  }));

  let handUpAt = -Infinity;
  offs.push(events.on('handUpgradeTier', ({ rowId, newTier, newValueMult }) => {
    const def = getRowDef(rowId);
    if (!def || performance.now() - handUpAt < HAND_UP_GAP_MS) return;
    handUpAt = performance.now();
    say({
      tag: 'HAND UPGRADE', tone: 'mint', icon: def.emblem, rank: 1, go: 'UPGRADES',
      text: `${def.label} reached tier ${newTier}`,
      sub: `Now pays ×${newValueMult.toFixed(2)}`,
      to: { view: 'upgrades', find: `.fx-urow[data-row-id="${rowId}"]` },
    });
  }));

  // Royal Flushes throw their own party.
  offs.push(events.on('handDiscovered', ({ type, index }) => {
    if (type !== 'Straight Flush') return;
    say({
      tag: 'RARE HAND FOUND', tone: 'silver', icon: '♣', rank: 2, go: 'HANDS',
      text: `New ${type}`,
      sub: decodeHand(index).map((c) => c.rank + SUIT_SYMBOL[c.suit]).join(' '),
      to: { view: 'hands', find: `.fx-hrow[data-hand="${type}"]` },
    });
  }));

  offs.push(events.on('rushHour', ({ phase }) => {
    if (phase === 'warm') return; // the meter in the top bar shows it
    const start = phase === 'start';
    say({
      tag: 'RUSH HOUR', tone: 'red', icon: '★', rank: start ? 4 : 2, go: 'FLOOR',
      text: start ? 'The crowd is pouring in!' : 'The crowd heads home',
      sub: start
        ? `Every table pays ×${(1 + rushBonus(state)).toFixed(2).replace(/\.?0+$/, '')} for ${Math.round(rushDurationMs(state) / 1000)}s`
        : 'Keep shuffling to bring them back',
      to: { view: 'game', table: null },
    });
  }));

  offs.push(events.on('hotTable', ({ phase, tableId }) => {
    if (phase !== 'call') return;
    say({
      tag: 'HOT TABLE', tone: 'red', icon: '♨', rank: 4, go: 'SIT DOWN',
      text: `Table ${tableId} is hot!`,
      sub: `Sit down now for ×${HOT.mult} payouts`,
      to: { view: 'game', table: tableId },
      fresh: () => state.hotCall?.tableId === tableId && Date.now() < state.hotCall.until,
    });
  }));

  offs.push(events.on('visitor', ({ kind, phase }) => {
    if (phase !== 'arriving') return;
    const id = state.visitor?.id;
    const back = kind === 'investor' && !!state.offers.invest;
    say({
      tag: 'SOMEONE IS HERE', tone: 'plum', icon: '!', rank: 3, go: 'FLOOR',
      text: applicantRole(kind) ? 'A job applicant walked in' : `${VISITOR_NAMES[kind]} ${back ? 'is back' : 'walked in'}`,
      sub: back ? 'See what your money made' : 'Talk to them on the casino floor',
      to: { view: 'game', table: null, find: '.fx-visitor' },
      fresh: () => state.visitor?.id === id,
    });
  }));

  offs.push(events.on('challenge', ({ phase, quit }) => {
    if (phase === 'start' || quit) return;
    const won = phase === 'complete';
    say({
      tag: won ? 'CHALLENGE BEATEN' : 'CHALLENGE OVER', tone: won ? 'green' : 'silver', icon: '◎', rank: won ? 3 : 2,
      go: won ? 'OPEN IT' : 'FLOOR',
      text: won ? 'You won a reward box' : 'Out of time',
      sub: won ? 'It is waiting in the Back Office' : 'See the Pit Boss for another go',
      to: won ? { view: 'manage', office: 'charms', find: '.fx-lucky__boxes' } : { view: 'game', table: null },
    });
  }));

  offs.push(events.on('trial', ({ phase, id, quit }) => {
    if (phase === 'start' || quit) return;
    const won = phase === 'complete';
    const def = TRIALS[id];
    say({
      tag: won ? 'CHALLENGE BEATEN' : 'CHALLENGE OVER', tone: won ? 'green' : 'silver', icon: def.icon, rank: won ? 3 : 2,
      go: 'CHALLENGES',
      text: won ? `${def.name} ${roman(state.trials.done[id])}` : `${def.name}: out of time`,
      sub: won ? trialReward(state, id, state.trials.done[id]) : 'Try again whenever you like',
      to: { view: 'challenges', find: card(id) },
    });
  }));

  // ── NEXT STEP and the shop: nothing announces these, so compare notes
  //    a moment after each change ──────────────────────────────────────

  /** What the shop has on offer: every open item, and each table that can be upgraded. */
  const onOffer = (): Map<string, { title: string; icon: string; table?: number }> => {
    const out = new Map<string, { title: string; icon: string; table?: number }>();
    for (const s of cashShelves(state, purchases, new Map())) {
      for (const it of s.items) {
        // These two open and close table by table.
        if (it.id !== 'line' && it.id !== 'table_upgrade' && it.state !== 'locked') out.set(it.id, it);
      }
    }
    for (const t of state.tables) {
      if (t.lines.length >= TABLE_DECK_COUNT && tableUpgradesOpen(state.angel.levels)) out.set(`table_upgrade:${t.id}`, { title: `Upgrade Table ${t.id}`, icon: '★', table: t.id });
    }
    return out;
  };

  let step = currentGuideStep(state, purchases);
  let offer = onOffer();
  /** When the player was first seen short of cash for the current step. */
  let savingSince: number | null = null;

  function compare(): void {
    const next = currentGuideStep(state, purchases);
    const was = step?.n ?? Infinity;
    // Only forwards: a cash-out sends the path back a few steps quietly.
    // The very end (no step left) counts only once everyone is hired.
    if (next ? next.n > was : step !== null) {
      cue('step');
      say({
        tag: 'STEP DONE', tone: 'mint', icon: '✓', rank: 2,
        text: next ? 'Next step' : 'Every step done!',
        sub: next?.text ?? 'The casino is all yours',
        go: next?.link === 'shop' ? 'SHOP' : next?.link === 'achievements' ? 'TROPHIES' : 'GAME',
        to: next ? stepDestination(state, next) : { view: 'game', table: null, find: '.fx-goal' },
        fresh: () => step?.id === next?.id,
      });
    }
    if (next?.id !== step?.id) savingSince = null;
    step = next;

    const saving = !!next && next.link === 'shop' && !!stepItem(next.id)?.saving;
    if (saving && next.pct < 1) savingSince ??= performance.now();
    else if (saving && savingSince !== null) {
      if (performance.now() - savingSince >= SAVING_MS && state.currentView !== 'shop') {
        cue('unlock');
        say({
          tag: 'YOU CAN AFFORD IT', tone: 'brass', icon: '$', rank: 2, go: 'SHOP',
          text: next.text,
          to: stepDestination(state, next),
          fresh: () => { const now = currentGuideStep(state, purchases); return now?.text === next.text && now.pct >= 1; },
        });
      }
      savingSince = null;
    }

    const now = onOffer();
    const fresh = [...now].filter(([id]) => !offer.has(id));
    offer = now;
    if (!fresh.length) return;
    const [id, first] = fresh[0]!;
    const isTable = first.table !== undefined;
    cue('unlock');
    say({
      tag: isTable ? 'TABLE FULL' : 'NEW IN THE SHOP', tone: 'brass', icon: first.icon, rank: 3, go: 'SHOP',
      text: fresh.map(([, it]) => it.title).join(', '),
      sub: isTable ? 'All 52 decks: ready to upgrade' : fresh.length > 1 ? 'Now unlocked' : 'You just unlocked it',
      to: { view: 'shop', find: card(isTable ? 'table_upgrade' : id), ...(isTable ? { shopTable: first.table! } : {}) },
    });
  }

  let timer: number | null = null;
  offs.push(events.on('change', () => {
    timer ??= window.setTimeout(() => { timer = null; compare(); }, 200);
  }));

  return () => {
    for (const f of offs) f();
    if (timer !== null) window.clearTimeout(timer);
    bubble.destroy();
  };
}
