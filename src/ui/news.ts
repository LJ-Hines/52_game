/**
 * News — turns the moments that make a sound into a bubble (NewsBubble.ts)
 * saying what happened, which leads to where it happened.
 *
 * Only for things that happen TO the player. What they just did themselves
 * (bought a deck, sat down, gave up) needs no telling, and nor do moments
 * with a party or pop-up of their own.
 *
 * Nothing about the shop makes a bubble: not what was bought, what can be
 * afforded or what just unlocked. Those moments only make their sound.
 */
import { tableUpgradesOpen } from '../game/angelPrestige';
import { ACHIEVEMENTS } from '../game/achievements';
import { chainAt } from '../game/combo';
import { chainCap, chainSpeedOf } from '../game/comboLapse';
import { cue, hushed } from '../game/gameAudio';
import { currentGuideStep, type GuideView } from '../game/guide';
import { decodeHand } from '../game/handCollection';
import { getRowDef } from '../game/handUpgrades';
import { rewardText, trialReward } from '../game/mysteries';
import { popupOn, onPopupChange } from '../game/popups';
import { ANGEL_UPGRADES } from '../game/angelPrestige';
import { autoOn } from '../game/prestigePerks';
import type { Purchases } from '../game/purchase';
import { rushBonus, rushDurationMs } from '../game/rushHour';
import { hotMult } from '../game/floorManager';
import type { GameState } from '../game/state';
import { TABLE_DECK_COUNT } from '../game/tables';
import { BOUNTIES, BOUNTY_CHIPS } from '../game/bounties';
import { RULES } from '../game/houseRules';
import { TRIALS, roman } from '../game/trials';
import { PUSH, PUSH_MISSIONS, pushCount } from '../game/dailyPush';
import { WANTED_HANDS } from '../game/wanted';
import { VISITOR_NAMES, applicantRole } from '../game/visitors';
import { SUIT_SYMBOL } from '../core/types';
import { formatMoney } from '../utils/format';
import { NewsBubble, type Destination, type News } from './NewsBubble';
import { handCards } from './HandBrowser';
import { cashShelves } from './shopItems';

const card = (id: string): string => `.fx-prod[data-id="${id}"]`;

/** Guided steps whose bar is simply cash saved towards one purchase. */
const isSavingStep = (id: string): boolean =>
  ['deck_2', 'chain', 'auto', 'doubler'].includes(id) || /^(mh|speed|table)_/.test(id);

/** Every step leads to its place; the ones about buying only to the goal card. */
const stepDestination = (step: GuideView): Destination => (step.link === 'achievements'
  ? { view: 'achievements', find: card('shuffle_master') }
  : { view: 'game', table: null, find: '.fx-goal' });

/** Must have been saving this long for being able to afford it to make a sound. */
const SAVING_MS = 5000;
/** Hand Upgrades level up all the time later on; don't mention each one. */
const HAND_UP_GAP_MS = 45_000;
/** A new board's first hands turn up quickly; don't mention each one. */
const WANTED_GAP_MS = 30_000;
/** Talents that pay all the time are only mentioned now and then. */
const TALENT_GAP_MS = 5 * 60_000;

export function attachNews(state: GameState, purchases: Purchases, onGo: (to: Destination) => void): () => void {
  const bubble = new NewsBubble(onGo);
  const say = (n: News): void => { if (popupOn('news') && !hushed()) bubble.add(n); };
  const { events } = state;
  const offs: (() => void)[] = [onPopupChange(() => { if (!popupOn('news')) bubble.clear(); })];

  // News from one casino means nothing in the other.
  offs.push(events.on('bonusRun', ({ phase }) => { if (phase === 'start' || phase === 'home') bubble.clear(); }));

  offs.push(events.on('achievement', ({ id, tier }) => {
    const def = ACHIEVEMENTS[id];
    if (!def) return;
    say({
      tag: 'ACHIEVEMENT', tone: 'gold', icon: def.emblem ?? '★', rank: 3, go: 'TROPHIES',
      text: def.tiers.length > 1 ? `${def.name} ${roman(tier)}` : def.name,
      sub: rewardText(state, def, tier),
      to: { view: 'achievements', find: `.fx-tnew[data-id="${id}"]` },
    });
  }));

  // The first time the shuffle chain reaches its cap: there's a trophy in staying there.
  offs.push(events.on('comboChange', ({ count }) => {
    const c = state.combo;
    if (c.bestHold > 0 || c.slidAt || count !== chainAt(chainCap(state), chainSpeedOf(state))) return;
    say({
      tag: 'MAX SHUFFLE CHAIN', tone: 'red', icon: '⛓', rank: 2, go: 'TROPHIES',
      text: 'Now hold it there!',
      sub: 'Keep shuffling for 1 minute to earn Chain Keeper',
      to: { view: 'achievements', find: card('chain_keeper') },
    });
  }));

  offs.push(events.on('dailyComplete', ({ id, reward, kind = 'daily' }) => {
    const set = kind === 'weekly' ? state.weekly : state.daily;
    say({
      tag: kind === 'weekly' ? 'WEEKLY MISSION DONE' : 'MISSION DONE', tone: kind === 'weekly' ? 'plum' : 'green',
      icon: '✓', rank: 3, go: 'MISSIONS',
      text: set.objectives.find((o) => o.id === id)?.label ?? 'Mission complete',
      sub: `+${formatMoney(reward)}`,
      to: { view: 'daily', find: `.fx-msn__set--${kind} .fx-msn__row[data-id="${id}"]` },
    });
  }));

  let wantedAt = -Infinity;
  offs.push(events.on('wanted', ({ type, index, left, reward }) => {
    const to: Destination = { view: 'daily', find: '.fx-wanted__top' };
    if (left === 0) {
      say({
        tag: 'WANTED BOARD CLEARED', tone: 'gold', icon: '!', rank: 4, go: 'WANTED',
        text: `All ${WANTED_HANDS} hands found`, sub: `+${formatMoney(reward)}`, to,
      });
      return;
    }
    if (performance.now() - wantedAt < WANTED_GAP_MS) return;
    wantedAt = performance.now();
    say({
      tag: 'WANTED HAND FOUND', tone: 'gold', icon: '!', rank: 2, go: 'WANTED',
      text: handCards(index).map((c) => c.rank + SUIT_SYMBOL[c.suit]).join(' '),
      sub: `${type} · ${left} left today`, to,
    });
  }));

  // The third one has a window of its own.
  offs.push(events.on('push', (e) => {
    if (e.phase === 'done') return;
    const to: Destination = { view: 'daily', find: '.fx-push__missions' };
    say(e.phase === 'new' ? {
      tag: 'TODAY\'S PUSH FOR 52!', tone: 'gold', icon: '★', rank: 3, go: 'SEE THEM',
      text: 'Three new missions', sub: `For ${PUSH.boost}× shuffle speed, all day`, to,
    } : {
      tag: 'PUSH MISSION DONE', tone: 'gold', icon: PUSH_MISSIONS[e.id].icon, rank: 3, go: 'PUSH',
      text: PUSH_MISSIONS[e.id].label, sub: `${pushCount(state)} of ${state.push.missions.length} done today`, to,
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

  // The very first Royal Flush throws a party too; this waits until it's closed.
  offs.push(events.on('handDiscovered', ({ type, index }) => {
    const royal = type === 'Royal Flush';
    if (!royal && type !== 'Straight Flush') return;
    const cards = decodeHand(index);
    if (royal) cards.push(cards.shift()!); // the ace counts low; here it goes on top
    say({
      tag: 'RARE HAND FOUND', tone: royal ? 'gold' : 'silver', icon: royal ? '♛' : '♣', rank: royal ? 3 : 2, go: 'HANDS',
      text: `New ${type}`,
      sub: cards.map((c) => c.rank + SUIT_SYMBOL[c.suit]).join(' '),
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

  const talentAt: Record<string, number> = {};
  offs.push(events.on('talent', ({ id, text, sub, tableId }) => {
    const now = performance.now();
    const rare = id === 'ripples' || id === 'familiar_faces';
    if (!rare && now - (talentAt[id] ?? -Infinity) < TALENT_GAP_MS) return;
    talentAt[id] = now;
    say({
      tag: ANGEL_UPGRADES[id]!.name.toUpperCase(), tone: 'gold', icon: '★', rank: 2, go: tableId ? 'TABLE' : 'FLOOR', text, sub,
      to: { view: 'game', table: tableId ?? null },
    });
  }));

  offs.push(events.on('hotTable', ({ phase, tableId }) => {
    if (phase !== 'call') return;
    say({
      tag: 'HOT TABLE', tone: 'red', icon: '♨', rank: 4, go: 'SIT DOWN',
      text: `Table ${tableId} is hot!`,
      sub: `Sit down now for ×${hotMult(state)} payouts`,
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
    if (won && !autoOn(state, 'pit')) return; // JobDoneModal says it.
    say({
      tag: won ? 'PIT BOSS JOB DONE' : 'PIT BOSS JOB OVER', tone: won ? 'green' : 'silver', icon: '◎', rank: won ? 3 : 2,
      go: won ? 'OPEN IT' : 'FLOOR',
      text: won ? 'You won a reward box' : 'Out of time',
      sub: won ? 'It is waiting in the Back Office' : 'See the Pit Boss for another go',
      to: won ? { view: 'manage', office: 'tables', find: '.fx-lucky__boxes' } : { view: 'game', table: null },
    });
  }));

  offs.push(events.on('trial', ({ phase, id, quit }) => {
    if (phase === 'start' || quit) return;
    const won = phase === 'complete';
    const def = TRIALS[id];
    say({
      tag: won ? 'CHALLENGE BEATEN' : 'CHALLENGE OVER', tone: won ? 'green' : 'silver', icon: def.icon, rank: won ? 3 : 2,
      go: 'CHALLENGES',
      text: won ? `${def.name} ${roman(state.trials.done[id])}` : `${def.name}: ${def.hand ? 'not this time' : 'out of time'}`,
      sub: won ? trialReward(state, id, state.trials.done[id]) : 'Try again whenever you like',
      to: { view: 'challenges', find: card(id) },
    });
  }));

  offs.push(events.on('bounty', ({ id, tier }) => {
    const def = BOUNTIES[id];
    say({
      tag: 'BOUNTY REACHED', tone: 'silver', icon: '♛', rank: 4, go: 'BOUNTIES',
      text: `+${BOUNTY_CHIPS} platinum for this run`,
      sub: def.goal(def.targets[tier - 1]!),
      to: { view: 'challenges', find: card(`bounty_${id}`) },
    });
  }));

  offs.push(events.on('houseRule', ({ phase, id }) => {
    if (phase !== 'beaten') return;
    say({
      tag: 'HOUSE RULE BEATEN', tone: 'gold', icon: RULES[id].icon, rank: 4, go: 'HOUSE RULES',
      text: RULES[id].name,
      sub: `${RULES[id].reward}, for good`,
      to: { view: 'challenges', find: card(`rule_${id}`) },
    });
  }));

  // ── NEXT STEP and the shop: nothing announces these, so compare notes
  //    a moment after each change ──────────────────────────────────────

  /** What the shop has on offer: every open item, and each table that can be upgraded. */
  const onOffer = (): Set<string> => {
    const out = new Set<string>();
    for (const s of cashShelves(state, purchases, new Map())) {
      for (const it of s.items) {
        // These two open and close table by table.
        if (it.id !== 'line' && it.id !== 'table_upgrade' && it.state !== 'locked') out.add(it.id);
      }
    }
    for (const t of state.tables) {
      if (t.lines.length >= TABLE_DECK_COUNT && tableUpgradesOpen(state.angel.levels)) out.add(`table_upgrade:${t.id}`);
    }
    return out;
  };

  let step = currentGuideStep(state, purchases);
  let offer = onOffer();
  /** When the player was first seen short of cash for the current step. */
  let savingSince: number | null = null;
  let away = !!state.bonusRun;
  /** Every hand found, and only tables missing for a cash-out. */
  let waiting = state.handsComplete && !state.runComplete;

  function compare(): void {
    // Two casinos aren't compared, and a bonus run has its own goal.
    if (state.bonusRun || away) {
      away = !!state.bonusRun;
      step = currentGuideStep(state, purchases);
      offer = onOffer();
      savingSince = null;
      waiting = false;
      return;
    }
    // The last table a cash-out was waiting for. (Finding the last hand has a party.)
    if (waiting && state.runComplete) {
      say({
        tag: 'READY TO CASH OUT', tone: 'silver', icon: '♛', rank: 4, go: 'CASH OUT',
        text: `${state.cashOutTables} tables and every hand found`,
        sub: `+${state.platinumPending} platinum when you cash out`,
        to: { view: 'manage', office: 'cash', find: '.fx-desk__main' },
        fresh: () => state.runComplete,
      });
    }
    waiting = state.handsComplete && !state.runComplete;
    const next = currentGuideStep(state, purchases);
    // Steps can also be done out of turn: then the one on the card stays.
    // Cashing out has its own big moment.
    if (next.n > step.n && next.id !== step.id && !step.id.startsWith('cash_out')) {
      cue('step');
      // Most steps are finished by buying something, which is no news.
      if (step.link !== 'shop') {
        say({
          tag: 'STEP DONE', tone: 'mint', icon: '✓', rank: 2,
          text: 'Next step',
          sub: next.link === 'shop' ? 'See what to aim for now' : next.text,
          go: next.link === 'achievements' ? 'TROPHIES' : 'GAME',
          to: stepDestination(next),
          fresh: () => step.id === next.id,
        });
      }
    }
    if (next.id !== step.id) savingSince = null;
    step = next;

    const saving = next.link === 'shop' && isSavingStep(next.id);
    if (saving && next.pct < 1) savingSince ??= performance.now();
    else if (saving && savingSince !== null) {
      if (performance.now() - savingSince >= SAVING_MS && state.currentView !== 'shop') cue('unlock');
      savingSince = null;
    }

    const now = onOffer();
    if ([...now].some((id) => !offer.has(id))) cue('unlock');
    offer = now;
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
