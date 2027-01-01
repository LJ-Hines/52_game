/**
 * ChallengesPanel — "The Back Room": opt-in, three-minute handicap runs.
 *
 * Locked until the 8th table (state.challengesOpen): the whole tab shows one
 * "???" box that says how to open it, like the Upgrades tab.
 *
 * One card per challenge: the rule, the goal for the next tier, the
 * permanent reward so far and next, and START (or the live meter + clock
 * and GIVE UP while it runs). Goals are fixed amounts, so they start out
 * almost impossible and get easier as the casino grows.
 *
 * The WANTED board hangs right under them: 52 hands to find today, for one
 * flat reward (game/wanted.ts). Nothing to start.
 *
 * The one-table challenges have a shelf of their own: one per poker hand, won
 * by building the matching table type.
 *
 * House Rules (game/houseRules.ts) follow once runs need two books: one rule for
 * a whole run, picked here for the next one.
 *
 * Today's Push for 52! (ui/TodaysPush.ts) goes on top once 12 tables have been
 * open: three missions a day.
 *
 * Bonus Runs (ui/BonusRuns.ts) come next, from the same 12 tables, and
 * wait at the bottom as a "???" until then.
 *
 * Run Bounties sit underneath from the first cash-out on: nothing to start,
 * they count by themselves and pay platinum (game/bounties.ts).
 */
import { GameState } from '../../game/state';
import {
  TRIALS, TRIAL_IDS, CASH_TRIAL_IDS, HAND_TRIAL_IDS, HAND_TRIAL_SHUFFLES, TRIAL_TIERS, activeTrial, canStartTrial, startTrial, abandonTrial,
  trialGoal, trialGoalText, trialAmount, roman, type TrialId,
} from '../../game/trials';
import { BOUNTIES, BOUNTY_CHIPS, BOUNTY_IDS, BOUNTY_TIERS, bountiesOpen, bountiesPaid, type BountyId } from '../../game/bounties';
import {
  RULES, RULE_CHIPS, RULE_IDS, dropRule, houseRulesOpen, pickRule, ruleBeaten, ruleOn, runIsYoung, startRuleNow, type RuleId,
} from '../../game/houseRules';
import { missionEndsAt } from '../../game/dailyHands';
import { WANTED, WANTED_HANDS, wantedHands } from '../../game/wanted';
import { collectionTotals } from '../../game/handCollection';
import { MYSTERY_ICON, MYSTERY_NAME, challengesHint, openMoreTables, rushKnown, trialReward, trialWorthText } from '../../game/mysteries';
import { formatMoney } from '../../utils/format';
import { h } from '../../utils/dom';
import { PaneFront, shelf, liveRender, compactCards, cardInfo } from '../paneKit';
import { windowArt } from '../art/cardArt';
import { phonePager } from '../phonePager';
import { handEl } from '../HandBrowser';
import { handColor } from '../handColors';
import { tagBox } from '../tagBox';
import { pushKey, pushShelf } from '../TodaysPush';
import { bonusKey, bonusShelf, openBonusPicker } from '../BonusRuns';

export function ChallengesPanel(state: GameState): HTMLElement {
  const open = (): boolean => state.challengesOpen;
  const front = PaneFront({
    theme: 'challenge',
    title: 'THE BACK ROOM',
    sub: !open() ? 'Nothing to see here yet.' : `Optional challenges. Switch one on and play under its rule for 3 minutes. Hit the goal to beat that tier and keep its reward for good${state.platinumUnlocked ? ', even after you cash out' : ''}. The goals never shrink, so a challenge that looks impossible now gets easier as your casino grows.`,
    purses: [
      { label: 'TIERS BEATEN', icon: '♛' },
      { label: 'RUNNING', icon: '⏱', tone: 'red' },
    ],
  });
  // The counters would give the secret away.
  if (!open()) front.el.querySelector('.fx-front__purses')?.remove();
  const host = h('div', { class: 'fx-pane__host' });
  const root = h('div', { class: 'view fx-pane view--challenges' }, front.el, host);

  const clock = (ms: number): string => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  function card(id: TrialId): HTMLElement {
    const def = TRIALS[id];
    const done = state.trials.done[id];
    const a = activeTrial(state);
    const running = a?.id === id;
    const maxed = done >= TRIAL_TIERS;
    const tier = running ? a!.tier : done;
    const rows: HTMLElement[] = [];
    if (done > 0) rows.push(h('p', { class: 'fx-prod__row fx-prod__row--now' }, h('span', {}, 'NOW'), h('b', {}, trialReward(state, id, done))));
    if (!maxed) {
      rows.push(h('p', { class: 'fx-prod__row fx-trial__goal' }, h('span', {}, 'GOAL'), h('b', {}, trialGoalText(id, tier))));
      rows.push(h('p', { class: 'fx-prod__row' }, h('span', {}, done ? 'NEXT' : 'REWARD'), h('b', {}, trialReward(state, id, done + 1))));
      const worth = trialWorthText(state, id);
      if (worth) rows.push(h('p', { class: 'fx-prod__row' }, h('span', {}, 'WORTH'), h('b', {}, worth)));
    }
    let foot: HTMLElement;
    if (maxed) {
      foot = h('div', { class: 'fx-prod__sold' }, '★ ALL TIERS BEATEN');
    } else if (running) {
      foot = h('div', { class: 'fx-trial__live' },
        h('div', { class: 'fx-prod__meter' },
          h('span', { class: 'fx-prod__meter-bar' }, h('span', { class: 'fx-prod__meter-fill', dataset: { fill: id } })),
          h('span', { class: 'fx-prod__meter-text', dataset: { text: id } }, '')),
        h('button', { class: 'fx-trial__quit', type: 'button', dataset: { quit: id } }, 'GIVE UP'));
    } else {
      const can = canStartTrial(state, id);
      const best = state.trials.best[id];
      foot = h('div', { class: 'fx-trial__foot' },
        best > 0 ? h('p', { class: 'fx-prod__note' }, `Best try at tier ${roman(tier + 1)}: ${trialAmount(id, best)}`) : null,
        can.ok
          ? h('button', { class: 'fx-prod__buy', type: 'button', dataset: { start: id } }, h('b', {}, 'START'), h('span', {}, `TIER ${roman(tier + 1)}`))
          : h('div', { class: 'fx-prod__lock' }, can.reason ?? 'Locked'));
    }
    return h('article', {
      class: `fx-prod fx-trial${running ? ' is-running' : ''}${maxed ? ' is-complete' : ''}`,
      dataset: { id },
    },
      h('div', { class: 'fx-prod__window' },
        ...windowArt(id, def.icon),
        h('div', { class: 'fx-prod__pips', aria: { label: `${done} of ${TRIAL_TIERS} tiers beaten` } },
          ...Array.from({ length: TRIAL_TIERS }, (_, i) => h('span', { class: i < done ? 'on' : '' }))),
        h('span', { class: 'fx-prod__badge' }, maxed ? '★ DONE' : `TIER ${roman(tier + 1)}`),
        running ? h('span', { class: 'fx-prod__ribbon' }, 'LIVE') : null,
        maxed ? h('span', { class: 'fx-prod__stamp' }, 'BEATEN') : null,
      ),
      cardInfo(def.name,
        h('p', { class: 'fx-prod__desc' }, def.rule),
        h('div', { class: 'fx-prod__rows' }, ...rows)),
      foot,
    );
  }

  function lockedBox(): HTMLElement {
    return h('div', { class: 'fx-lucky__locked' },
      h('span', { class: 'fx-lucky__what', aria: { hidden: 'true' } }, MYSTERY_ICON),
      h('div', {}, h('b', {}, MYSTERY_NAME), h('span', {}, `🔒 ${challengesHint(state)}`)));
  }

  const beatenOf = (ids: readonly TrialId[]): number => ids.reduce((n, id) => n + state.trials.done[id], 0);
  const tiers = (ids: readonly TrialId[]): string => `${beatenOf(ids)}/${ids.length * TRIAL_TIERS} TIERS`;

  /** A run bounty: same card as a challenge, with a meter and no button. */
  function bountyCard(id: BountyId): HTMLElement {
    const def = BOUNTIES[id];
    const paid = state.bounties.paid[id];
    const tiers = def.targets.length;
    const done = paid >= tiers;
    const blocked = done ? null : def.blocked?.(state) ?? null;
    return h('article', { class: `fx-prod fx-trial fx-bounty${done ? ' is-complete' : ''}`, dataset: { id: `bounty_${id}` } },
      h('div', { class: 'fx-prod__window' },
        ...windowArt(def.art, def.icon),
        h('div', { class: 'fx-prod__pips', aria: { label: `${paid} of ${tiers} tiers reached this run` } },
          ...def.targets.map((_, i) => h('span', { class: i < paid ? 'on' : '' }))),
        h('span', { class: 'fx-prod__badge' }, done ? '★ DONE' : `TIER ${roman(paid + 1)}`),
        done ? h('span', { class: 'fx-prod__stamp' }, 'PAID') : null,
      ),
      cardInfo(def.name,
        h('p', { class: 'fx-prod__desc' }, def.desc),
        h('div', { class: 'fx-prod__rows' },
          paid ? h('p', { class: 'fx-prod__row fx-prod__row--now' }, h('span', {}, 'THIS RUN'), h('b', {}, `+${paid * BOUNTY_CHIPS} ♛`)) : null,
          done ? null : h('p', { class: 'fx-prod__row' }, h('span', {}, 'GOAL'), h('b', {}, def.goal(def.targets[paid]!))),
          done ? null : h('p', { class: 'fx-prod__row' }, h('span', {}, 'REWARD'), h('b', {}, `+${BOUNTY_CHIPS} platinum chip`)))),
      done ? h('div', { class: 'fx-prod__sold' }, '★ BACK NEXT RUN')
        : blocked ? h('div', { class: 'fx-prod__lock' }, `🔒 ${blocked}`)
          : h('div', { class: 'fx-prod__meter' },
            h('span', { class: 'fx-prod__meter-bar' }, h('span', { class: 'fx-prod__meter-fill', dataset: { fill: `bounty_${id}` } })),
            h('span', { class: 'fx-prod__meter-text', dataset: { text: `bounty_${id}` } }, '')),
    );
  }

  /** Today's WANTED board: how it's going, then a poster per hand. */
  function wantedShelf(): HTMLElement {
    const board = state.wanted!;
    const found = new Set(board.found);
    return shelf({
      slug: 'wanted', title: 'Wanted Today', layout: 'free',
      blurb: `Find all ${WANTED_HANDS} before midnight. They count by themselves on any table, scored or not. Tomorrow brings a new board.`,
      badge: `${found.size}/${WANTED_HANDS} FOUND`,
      body: [
        h('div', { class: 'fx-wanted__top' },
          tagBox('FOUND', 'gold',
            h('b', {}, `${found.size} of ${WANTED_HANDS}`),
            h('span', { class: 'fx-prod__meter-bar' }, h('span', { class: 'fx-prod__meter-fill', style: { width: `${Math.floor((found.size / WANTED_HANDS) * 100)}%` } }))),
          tagBox('REWARD', 'green', h('b', {}, formatMoney(WANTED.reward)), h('span', {}, board.paid ? 'Paid. Well hunted!' : 'for finding them all')),
          tagBox('TIME LEFT', 'plum', h('b', { dataset: { wantedClock: '1' } }, ''), h('span', {}, 'new board at midnight'))),
        h('div', { class: 'fx-wanted' }, ...wantedHands(board.day).map((w) => {
          const got = found.has(w.index);
          return h('div', {
            class: `fx-wanted__poster${got ? ' is-found' : ' is-missing'}`, style: { '--acc': handColor(w.type) },
          }, h('small', {}, w.type.toUpperCase()), handEl(w.index), got ? h('span', { class: 'fx-wanted__stamp' }, 'FOUND') : null);
        })),
      ],
    });
  }

  /** A House Rule: one limit for a whole run. */
  function ruleCard(id: RuleId): HTMLElement {
    const def = RULES[id];
    const done = ruleBeaten(state, id);
    const live = ruleOn(state, id);
    const next = state.house.next === id;
    const button = (cls: string, data: Record<string, string>, big: string, small: string): HTMLElement =>
      h('button', { class: cls, type: 'button', dataset: data }, h('b', {}, big), h('span', {}, small));
    let foot: HTMLElement;
    if (done) foot = h('div', { class: 'fx-prod__sold' }, '★ BEATEN');
    else if (live) {
      foot = h('div', { class: 'fx-trial__live' },
        h('div', { class: 'fx-prod__meter' },
          h('span', { class: 'fx-prod__meter-bar' }, h('span', { class: 'fx-prod__meter-fill', dataset: { fill: `rule_${id}` } })),
          h('span', { class: 'fx-prod__meter-text', dataset: { text: `rule_${id}` } }, '')),
        h('button', { class: 'fx-trial__quit', type: 'button', dataset: { dropRule: id } }, 'DROP THE RULE'));
    } else {
      foot = h('div', { class: 'fx-trial__foot' },
        next
          ? button('fx-prod__buy is-picked', { pickRule: id }, 'PICKED', 'STARTS NEXT RUN')
          : button('fx-prod__buy', { pickRule: id }, 'NEXT RUN', state.house.next ? 'PICK THIS ONE' : 'PICK'),
        runIsYoung(state) ? button('fx-prod__buy is-now', { startRule: id }, 'START NOW', 'THIS RUN') : null);
    }
    return h('article', {
      class: `fx-prod fx-trial fx-rule${live ? ' is-running' : ''}${next ? ' is-pinned' : ''}${done ? ' is-complete' : ''}`,
      dataset: { id: `rule_${id}` },
    },
      h('div', { class: 'fx-prod__window' },
        ...windowArt(`rule_${id}`, def.icon),
        live || next ? h('span', { class: 'fx-prod__ribbon' }, live ? 'LIVE' : 'NEXT') : null,
        done ? h('span', { class: 'fx-prod__stamp' }, 'BEATEN') : null,
      ),
      cardInfo(def.name,
        h('p', { class: 'fx-prod__desc' }, def.rule),
        h('div', { class: 'fx-prod__rows' },
          h('p', { class: `fx-prod__row${done ? ' fx-prod__row--now' : ''}` }, h('span', {}, done ? 'NOW' : 'REWARD'), h('b', {}, def.reward)),
          done ? null : h('p', { class: 'fx-prod__row' }, h('span', {}, 'ALSO'), h('b', {}, `+${RULE_CHIPS} platinum chips`)))),
      foot,
    );
  }

  const view = liveRender({
    state, root, host,
    also: ['trial', 'houseRule', 'bonusRun'],
    key: () => {
      if (!open()) return `secret ${challengesHint(state)}`;
      const a = activeTrial(state);
      return JSON.stringify([pushKey(state), bonusKey(state), state.wanted && [state.wanted.day, state.wanted.found.length], houseRulesOpen(state) && [state.house, runIsYoung(state)], bountiesOpen(state) && [state.bounties.paid, BOUNTY_IDS.map((id) => BOUNTIES[id].blocked?.(state))], state.trials.done, a?.id ?? null, a?.tier ?? null, rushKnown(state), HAND_TRIAL_IDS.map((id) => trialWorthText(state, id)),
        TRIAL_IDS.map((id) => Math.floor(state.trials.best[id]))]);
    },
    render: () => !open() ? [shelf({ slug: 'ch-secret', title: MYSTERY_NAME, body: lockedBox(), layout: 'free' })] : [...(state.push.open ? [pushShelf(state)] : []), ...(state.bonus.open ? [bonusShelf(state)] : []), shelf({
      slug: 'trials',
      title: 'Challenges',
      blurb: 'One at a time. The rule applies to every table while the clock runs. Give up whenever you like; nothing is lost.',
      badge: tiers(CASH_TRIAL_IDS),
      body: CASH_TRIAL_IDS.map(card),
    }), ...(state.wanted ? [wantedShelf()] : []), shelf({
      slug: 'onetable',
      title: 'One-Table Challenges',
      blurb: `One hand, one table, ${HAND_TRIAL_SHUFFLES} shuffles. Being rich won't win these: sit at the table you built for that hand.`,
      badge: tiers(HAND_TRIAL_IDS),
      body: HAND_TRIAL_IDS.map(card),
    }), ...(houseRulesOpen(state) ? [shelf({
      slug: 'house',
      title: 'House Rules',
      blurb: 'One rule for a whole run. Find every poker hand once, then cash out to beat it. You can\'t lose: drop the rule and the run carries on as normal.',
      badge: `${state.house.done.length}/${RULE_IDS.length} BEATEN`,
      body: RULE_IDS.map(ruleCard),
    })] : []), ...(bountiesOpen(state) ? [shelf({
      slug: 'bounties',
      title: 'Run Bounties',
      blurb: 'Nothing to start: these count by themselves, and begin again each run. Their platinum joins your cash-out.',
      badge: `+${bountiesPaid(state) * BOUNTY_CHIPS} OF ${BOUNTY_TIERS * BOUNTY_CHIPS} ♛ THIS RUN`,
      body: BOUNTY_IDS.map(bountyCard),
    })] : []), ...(state.bonus.open ? [] : [bonusShelf(state)])],
    live: () => {
      if (!open()) return;
      front.setPurse(0, `${beatenOf(TRIAL_IDS)}/${TRIAL_IDS.length * TRIAL_TIERS}`);
      const untilNew = host.querySelector<HTMLElement>('[data-wanted-clock]');
      if (untilNew) {
        const min = Math.max(1, Math.ceil((missionEndsAt('daily') - Date.now()) / 60_000));
        const line = min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min}m`;
        if (untilNew.textContent !== line) untilNew.textContent = line;
      }
      if (bountiesOpen(state)) for (const id of BOUNTY_IDS) {
        const def = BOUNTIES[id];
        const goal = def.targets[state.bounties.paid[id]];
        const bar = host.querySelector<HTMLElement>(`[data-fill="bounty_${id}"]`);
        const say = host.querySelector<HTMLElement>(`[data-text="bounty_${id}"]`);
        if (!goal || !bar || !say) continue;
        const have = Math.min(goal, def.have(state));
        bar.style.width = `${Math.floor((have / goal) * 100)}%`;
        const line = `${def.show(have)} / ${def.show(goal)}`;
        if (say.textContent !== line) say.textContent = line;
      }
      const rule = state.house.active;
      if (rule) {
        const { discovered, total } = collectionTotals(state.handCollection);
        const share = state.handsComplete ? 1 : discovered / total;
        const bar = host.querySelector<HTMLElement>(`[data-fill="rule_${rule}"]`);
        const say = host.querySelector<HTMLElement>(`[data-text="rule_${rule}"]`);
        if (bar) bar.style.width = `${Math.floor(share * 100)}%`;
        const line = state.runComplete ? 'Every hand found: cash out to beat it' : state.handsComplete ? `Every hand found: ${openMoreTables(state).toLowerCase()} to cash out` : `${(Math.floor(share * 1000) / 10).toFixed(1)}% of hands found`;
        if (say && say.textContent !== line) say.textContent = line;
      }
      const a = activeTrial(state);
      front.setPurse(1, a ? `${TRIALS[a.id].name.toUpperCase()} ${clock(a.endsAt - Date.now())}` : 'NONE');
      if (!a) return;
      const goal = trialGoal(a.id, a.tier);
      const fill = host.querySelector<HTMLElement>(`[data-fill="${a.id}"]`);
      if (fill) fill.style.width = `${Math.min(100, Math.floor((a.score / goal) * 100))}%`;
      const txt = host.querySelector<HTMLElement>(`[data-text="${a.id}"]`);
      const t = `${trialAmount(a.id, a.score)} / ${trialAmount(a.id, goal)} · ${TRIALS[a.id].hand ? `${HAND_TRIAL_SHUFFLES - a.shuffles} shuffles, ` : ''}${clock(a.endsAt - Date.now())} left`;
      if (txt && txt.textContent !== t) txt.textContent = t;
    },
  });

  host.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    const start = el.closest<HTMLElement>('[data-start]');
    if (start) { startTrial(state, start.dataset.start as TrialId); return; }
    if (el.closest('[data-bonus-play]')) { openBonusPicker(state); return; }
    if (el.closest('[data-quit]')) { abandonTrial(state); return; }
    const pick = el.closest<HTMLElement>('[data-pick-rule]');
    if (pick) { pickRule(state, pick.dataset.pickRule as RuleId); return; }
    const now = el.closest<HTMLElement>('[data-start-rule]');
    if (now) {
      const id = now.dataset.startRule as RuleId;
      if (confirm(`Play this run under ${RULES[id].name}?\n\n${RULES[id].rule}\n\nAnything the rule forbids comes off the floor now, ${id === 'no_staff' ? 'your managers leave' : 'your managers leave until you have the tables for them'}, and the Hands book starts again from empty. You keep your cash.`)) startRuleNow(state, id);
      return;
    }
    const drop = el.closest<HTMLElement>('[data-drop-rule]');
    if (drop && confirm(`Drop ${RULES[drop.dataset.dropRule as RuleId].name}?\n\nThis run carries on as a normal one and won't beat the rule. You can't put the rule back on this run.`)) dropRule(state);
  });

  const offCompact = compactCards(root);
  const pager = phonePager(root, { id: 'challenges', shelves: { 'ch-secret': [MYSTERY_ICON, MYSTERY_NAME], push: ['★', 'PUSH'], bonus: state.bonus.open ? ['♜', 'BONUS'] : [MYSTERY_ICON, MYSTERY_NAME], trials: ['⏱', '3 MIN'], wanted: ['!', 'WANTED'], onetable: ['♠', 'ONE TABLE'], house: ['§', 'RULES'], bounties: ['♛', 'BOUNTIES'] } });
  (root as { __cleanup?: () => void }).__cleanup = () => { view.off(); offCompact(); pager.off(); };
  return root;
}
