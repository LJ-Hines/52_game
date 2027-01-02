/**
 * ChallengesPanel — "The Back Room", laid out like the Shop (storefront.ts):
 * signs down the side, one line per challenge.
 *
 * Locked until the 8th table (state.challengesOpen): one "???" sign that says
 * how to open it, like the Upgrades tab.
 *
 *   3 MINUTES    opt-in handicaps with a clock. Goals are fixed amounts, so
 *                they start almost impossible and get easier.
 *   ONE TABLE    one per poker hand, won by building the matching table type
 *   HOUSE RULES  one rule for a whole run (game/houseRules.ts), once runs
 *                need two books
 *   BOUNTIES     count by themselves and pay platinum (game/bounties.ts),
 *                from the first cash-out on
 *   ???          Bonus Runs, until they open a tab of their own
 *
 * A line has the picture, name and goal, the rule (PC), the reward so far and
 * next, and START, or the live meter and GIVE UP while it runs. On phones
 * START and GIVE UP work from the list; tapping a line opens the whole card.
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
import { collectionTotals } from '../../game/handCollection';
import { MYSTERY_ICON, MYSTERY_NAME, bonusRunsHint, challengesHint, openMoreTables, rushKnown, trialReward, trialWorthText } from '../../game/mysteries';
import { h } from '../../utils/dom';
import { ask } from '../Ask';
import { tagBox } from '../tagBox';
import { liveRender, compactCards, cardInfo } from '../paneKit';
import { windowArt } from '../art/cardArt';
import { Storefront, storeSection, sumBox, setSum, type SectionSign } from '../storefront';

export function ChallengesPanel(state: GameState): HTMLElement {
  const open = (): boolean => state.challengesOpen;
  const store = Storefront({
    id: 'challenges', cls: 'fx-pane view--challenges', title: 'THE BACK ROOM', label: 'Kinds of challenge',
    onOpen: () => view.refresh(true),
  });
  const { root, counter: host } = store;

  const clock = (ms: number): string => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  /** A labelled line of a card. `cls` says where a closed row puts it. */
  const line = (cls: string, label: string, ...text: (Node | string)[]): HTMLElement =>
    h('p', { class: `fx-prod__row ${cls}` }, h('span', {}, label), h('b', {}, ...text));
  const meter = (id: string): HTMLElement => h('div', { class: 'fx-prod__meter' },
    h('span', { class: 'fx-prod__meter-bar' }, h('span', { class: 'fx-prod__meter-fill', dataset: { fill: id } })),
    h('b', { class: 'fx-prod__meter-short', dataset: { short: id } }, ''),
    h('span', { class: 'fx-prod__meter-text', dataset: { text: id } }, ''));
  /** Fill a meter in place. `short` is what fits on the bar of a closed row. */
  function paint(id: string, share: number, text: string, short: string): void {
    const bar = host.querySelector<HTMLElement>(`[data-fill="${id}"]`);
    if (bar) bar.style.width = `${Math.min(100, Math.floor(share * 100))}%`;
    for (const [sel, t] of [['text', text], ['short', short]] as const) {
      const el = host.querySelector<HTMLElement>(`[data-${sel}="${id}"]`);
      if (el && el.textContent !== t) el.textContent = t;
    }
  }

  function card(id: TrialId): HTMLElement {
    const def = TRIALS[id];
    const done = state.trials.done[id];
    const a = activeTrial(state);
    const running = a?.id === id;
    const maxed = done >= TRIAL_TIERS;
    const tier = running ? a!.tier : done;
    const rows: HTMLElement[] = [];
    if (done > 0) rows.push(line('fx-prod__row--now fx-trial__won', 'NOW', trialReward(state, id, done)));
    if (!maxed) {
      // "in 200 shuffles" is the same on every line, so a phone's list drops it.
      const [what, time] = trialGoalText(id, tier).split(' in ');
      const [, verb, much] = /^(Make )?(.*)$/.exec(what!)!;
      rows.push(line('fx-trial__goal', 'GOAL', verb ? h('i', {}, verb) : '', much!, h('i', { class: 'fx-trial__time' }, ` in ${time}`)));
      rows.push(line('fx-trial__next', done ? 'NEXT' : 'REWARD', trialReward(state, id, done + 1)));
      const worth = trialWorthText(state, id);
      if (worth) rows.push(line('fx-trial__worth', 'WORTH', worth));
    }
    let foot: HTMLElement;
    if (maxed) {
      foot = h('div', { class: 'fx-prod__sold' }, '★ ALL TIERS BEATEN');
    } else if (running) {
      foot = h('div', { class: 'fx-trial__live' }, meter(id),
        h('button', { class: 'fx-trial__quit', type: 'button', dataset: { quit: id } }, 'GIVE UP'));
    } else {
      const can = canStartTrial(state, id);
      const best = state.trials.best[id];
      foot = h('div', { class: 'fx-trial__foot' },
        best > 0 ? h('p', { class: 'fx-prod__note' }, `Best try at tier ${roman(tier + 1)}: ${trialAmount(id, best)}`) : null,
        can.ok ? null : h('p', { class: 'fx-prod__note' }, can.reason ?? 'Locked'),
        h('button', { class: 'fx-prod__buy', type: 'button', disabled: !can.ok, title: can.reason ?? '', dataset: { start: id } },
          h('b', {}, 'START'), h('span', {}, `TIER ${roman(tier + 1)}`)));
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

  const lockedBox = (hint: string): HTMLElement => h('div', { class: 'fx-lucky__locked' },
    h('span', { class: 'fx-lucky__what', aria: { hidden: 'true' } }, MYSTERY_ICON),
    h('div', {}, h('b', {}, MYSTERY_NAME), h('span', {}, `🔒 ${hint}`)));

  const beatenOf = (ids: readonly TrialId[]): number => ids.reduce((n, id) => n + state.trials.done[id], 0);

  const goalText = (t: string): (Node | string)[] => [t.replace(/ in one run$/, ''), h('i', {}, ' in one run')];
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
          paid ? line('fx-prod__row--now fx-trial__won', 'THIS RUN', `+${paid * BOUNTY_CHIPS} ♛`) : null,
          done ? null : line('fx-trial__goal', 'GOAL', ...goalText(def.goal(def.targets[paid]!))),
          done ? null : line('fx-trial__next', 'REWARD', `+${BOUNTY_CHIPS} platinum chip`))),
      done ? h('div', { class: 'fx-prod__sold' }, '★ BACK NEXT RUN')
        : blocked ? h('div', { class: 'fx-prod__lock' }, `🔒 ${blocked}`)
          : meter(`bounty_${id}`),
    );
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
        meter(`rule_${id}`),
        h('button', { class: 'fx-trial__quit', type: 'button', dataset: { dropRule: id } }, 'DROP', h('i', {}, ' THE RULE')));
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
          line(done ? 'fx-prod__row--now fx-trial__won' : 'fx-trial__next', done ? 'NOW' : 'REWARD', def.reward),
          done ? null : line('fx-trial__also', 'ALSO', `+${RULE_CHIPS} platinum chips`))),
      foot,
    );
  }

  interface Section { sign: SectionSign; title: string; about?: string; cards?: HTMLElement[]; body?: HTMLElement }
  function sections(): Section[] {
    const tiers = (ids: readonly TrialId[]): string => `${beatenOf(ids)}/${ids.length * TRIAL_TIERS}`;
    const out: Section[] = [{
      sign: { slug: 'trials', name: '3 MINUTES', note: tiers(CASH_TRIAL_IDS), label: 'Three-minute challenges', art: () => windowArt('hands_only', '⏱') },
      title: 'Challenges', cards: CASH_TRIAL_IDS.map(card),
      about: `One at a time, on every table. Rewards are yours for good${state.platinumUnlocked ? ', even after you cash out' : ''}, and losing is free. Goals never grow, so your casino catches up with them.`,
    }, {
      sign: { slug: 'onetable', name: 'ONE TABLE', note: tiers(HAND_TRIAL_IDS), label: 'One-table challenges', art: () => windowArt('only_flushes', '♠') },
      title: 'One-Table Challenges', cards: HAND_TRIAL_IDS.map(card),
      about: `Only that hand pays, only at the table you sit at. ${HAND_TRIAL_SHUFFLES} shuffles, 3 minutes.`,
    }];
    if (houseRulesOpen(state)) out.push({
      sign: { slug: 'house', name: 'HOUSE RULES', note: `${state.house.done.length}/${RULE_IDS.length}`, label: 'House rules', art: () => windowArt('rule_no_pairs', '§') },
      title: 'House Rules', cards: RULE_IDS.map(ruleCard),
      about: `One rule for a whole run. Find every hand once, then cash out to beat it. Each one also pays ${RULE_CHIPS} platinum chips, and you can drop it any time.`,
    });
    if (bountiesOpen(state)) out.push({
      sign: { slug: 'bounties', name: 'BOUNTIES', note: `${bountiesPaid(state)}/${BOUNTY_TIERS}`, label: 'Run bounties', art: () => windowArt('royal_flush', '♛') },
      title: 'Run Bounties', cards: BOUNTY_IDS.map(bountyCard),
      about: 'Nothing to start: these count by themselves, and begin again each run. Their platinum joins your cash-out.',
    });
    if (!state.bonus.open) out.push({
      sign: { slug: 'bonus', name: MYSTERY_NAME, label: 'A mystery', art: () => windowArt('', MYSTERY_ICON) },
      title: MYSTERY_NAME, body: lockedBox(bonusRunsHint(state)),
    });
    return out;
  }

  /** Beaten ones go to the end, but only when a section is opened, so no
   *  line moves while you are reading. */
  let sunkFor = '';
  let sunk = new Set<string>();

  const view = liveRender({
    state, root, host,
    also: ['trial', 'houseRule'],
    key: () => {
      if (!open()) return `secret ${challengesHint(state)}`;
      const a = activeTrial(state);
      return JSON.stringify([state.bonus.open || bonusRunsHint(state), houseRulesOpen(state) && [state.house, runIsYoung(state)], bountiesOpen(state) && [state.bounties.paid, BOUNTY_IDS.map((id) => BOUNTIES[id].blocked?.(state))], state.trials.done, a?.id ?? null, a?.tier ?? null, rushKnown(state), HAND_TRIAL_IDS.map((id) => trialWorthText(state, id)),
        TRIAL_IDS.map((id) => Math.floor(state.trials.best[id]))]);
    },
    render: () => {
      if (!open()) {
        store.setSigns([{ slug: 'ch-secret', name: MYSTERY_NAME, art: () => windowArt('', MYSTERY_ICON) }]);
        return [storeSection({
          slug: 'ch-secret', title: MYSTERY_NAME, open: true, body: lockedBox(challengesHint(state)), about: 'Nothing to see here yet.',
        })];
      }
      const list = sections();
      store.setSigns(list.map((x) => x.sign));
      if (sunkFor !== store.open()) {
        sunkFor = store.open();
        sunk = new Set(list.flatMap((x) => x.cards ?? []).filter((c) => c.classList.contains('is-complete')).map((c) => c.dataset.id!));
      }
      return list.map(({ sign, title, about, cards, body }) => storeSection({
        slug: sign.slug, title, open: store.open() === sign.slug,
        head: [sumBox('tiers', sign.slug === 'house' ? 'RULES BEATEN' : sign.slug === 'bounties' ? 'PLATINUM THIS RUN' : 'TIERS BEATEN', 'fx-trial__count'), sumBox('now', 'RUNNING')],
        body: body ?? h('div', { class: 'fx-store__rows' },
          ...cards!.sort((a, b) => Number(sunk.has(a.dataset.id!)) - Number(sunk.has(b.dataset.id!)))),
        about,
      }));
    },
    live: () => {
      if (!open()) return;
      const a = activeTrial(state);
      const count = (slug: string, have: number, all: number): void => {
        const el = host.querySelector<HTMLElement>(`[data-shelf="${slug}"]`);
        if (el) setSum(el, 'tiers', `${have}/${all}`, have / all);
      };
      count('trials', beatenOf(CASH_TRIAL_IDS), CASH_TRIAL_IDS.length * TRIAL_TIERS);
      count('onetable', beatenOf(HAND_TRIAL_IDS), HAND_TRIAL_IDS.length * TRIAL_TIERS);
      count('house', state.house.done.length, RULE_IDS.length);
      count('bounties', bountiesPaid(state) * BOUNTY_CHIPS, BOUNTY_TIERS * BOUNTY_CHIPS);
      if (bountiesOpen(state)) for (const id of BOUNTY_IDS) {
        const def = BOUNTIES[id];
        const goal = def.targets[state.bounties.paid[id]];
        if (!goal) continue;
        const have = Math.min(goal, def.have(state));
        const text = `${def.show(have)} / ${def.show(goal)}`;
        paint(`bounty_${id}`, have / goal, text, text);
      }
      const rule = state.house.active;
      if (rule) {
        const { discovered, total } = collectionTotals(state.handCollection);
        const share = state.handsComplete ? 1 : discovered / total;
        const found = `${(Math.floor(share * 1000) / 10).toFixed(1)}%`;
        paint(`rule_${rule}`, share,
          state.runComplete ? 'Every hand found: cash out to beat it' : state.handsComplete ? `Every hand found: ${openMoreTables(state).toLowerCase()} to cash out` : `${found} of hands found`,
          state.runComplete ? 'CASH OUT NOW' : state.handsComplete ? 'ALL HANDS FOUND' : `${found} of hands`);
      }
      const left = a ? clock(a.endsAt - Date.now()) : '';
      const shuffles = a && TRIALS[a.id].hand ? `${HAND_TRIAL_SHUFFLES - a.shuffles} shuffles` : '';
      setSum(host, 'now', a ? `${TRIALS[a.id].name} · ${left}` : rule ? RULES[rule].name : 'NONE', a ? (a.endsAt - Date.now()) / (a.endsAt - a.startedAt) : 0, shuffles.replace('shuffles', 'left'));
      if (!a) return;
      const goal = trialGoal(a.id, a.tier);
      const score = `${trialAmount(a.id, a.score)} / ${trialAmount(a.id, goal)}`;
      paint(a.id, a.score / goal, `${score} · ${shuffles ? `${shuffles}, ` : ''}${left} left`, score);
    },
  });

  host.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    const start = el.closest<HTMLElement>('[data-start]');
    if (start) { startTrial(state, start.dataset.start as TrialId); return; }
    if (el.closest('[data-quit]')) { abandonTrial(state); return; }
    const pick = el.closest<HTMLElement>('[data-pick-rule]');
    if (pick) { pickRule(state, pick.dataset.pickRule as RuleId); return; }
    const now = el.closest<HTMLElement>('[data-start-rule]');
    if (now) {
      const id = now.dataset.startRule as RuleId;
      void ask({
        title: RULES[id].name.toUpperCase(), icon: RULES[id].icon, yes: 'PLAY THIS RUN',
        body: [
          tagBox('THE RULE', 'plum', h('p', {}, RULES[id].rule)),
          tagBox('RIGHT NOW', 'red', h('p', {}, `Anything the rule forbids comes off the floor, ${id === 'no_staff' ? 'your managers leave' : 'your managers leave until you have the tables for them'}, and the Hands book starts again from empty.`)),
          tagBox('YOU KEEP', 'green', h('p', {}, 'Your cash.')),
        ],
      }).then((yes) => { if (yes) startRuleNow(state, id); });
      return;
    }
    const drop = el.closest<HTMLElement>('[data-drop-rule]');
    if (!drop) return;
    const id = drop.dataset.dropRule as RuleId;
    void ask({
      title: `DROP ${RULES[id].name.toUpperCase()}?`, icon: RULES[id].icon, yes: 'DROP IT', no: 'KEEP IT', danger: true,
      body: ['This run carries on as a normal one and won\'t beat the rule. You can\'t put the rule back on this run.'],
    }).then((yes) => { if (yes && state.house.active === id) dropRule(state); });
  });

  const offCompact = compactCards(root, { through: '.fx-prod__buy, .fx-trial__quit' });
  (root as { __cleanup?: () => void }).__cleanup = () => { view.off(); offCompact(); store.off(); };
  return root;
}
