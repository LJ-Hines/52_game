/**
 * ManagePanel — "The Back Office".
 *
 *   Lucky Charms (Pit Boss, 6 tables): reward boxes to open, your charms,
 *     and which table each one is on (luckySlots per table).
 *   Cash out + platinum (the first time every hand is found): locked until then.
 *
 * After that the office has three pages (header buttons):
 *   CASH OUT       the cash-out desk (progress to the next chips, what
 *                  resets and what you keep)
 *   TALENT LEDGER  the platinum skill tree in an open ledger
 *                  (TalentLedger.ts), plus switches for owned automation
 *   LUCKY CHARMS   the Pit Boss's charms
 *
 * Rebuilds only when something on screen changes (never mid-click).
 */
import { MYSTERY_ICON, MYSTERY_NAME, cashOutHint, tenTablesHint } from '../../game/mysteries';
import { collectionTotals } from '../../game/handCollection';
import { KEEP_TABLE_CHIPS, chosenTable, keepTableOwned, movingTable } from '../../game/keptTable';
import { handUpgradesOn } from '../../game/visitors';
import { payTablesUnlocked } from '../../game/payTables';
import { BOUNTY_CHIPS, bountiesPaid } from '../../game/bounties';
import { RULES, RULE_CHIPS, houseRulesOpen, ruleChips } from '../../game/houseRules';
import { GameState, payoutText } from '../../game/state';
import { Purchases } from '../../game/purchase';
import { SaveSystem } from '../../game/saveSystem';
import { h } from '../../utils/dom';
import { boxTag, tagBox } from '../tagBox';
import { formatMoney, formatShort } from '../../utils/format';
import {
  ANGEL_CONFIG,
  TWO_ROUND_CASH_OUTS,
  roundsNeeded,
  computeAngelEffects,
  handKeep,
  ANGEL_UPGRADES, TABLE_CAP_BASE, TALENT_RESET_FEE, talentsWorth,
} from '../../game/angelPrestige';
import { PaneFront, shelf, segmented, liveRender } from '../paneKit';
import { startCashOutTour } from '../CashOutTour';
import { phonePager } from '../phonePager';
import { TalentLedger, talentLedgerKey, talentsReady, selectTalent, toggleTalentEntry } from '../TalentLedger';
import type { OfficePage } from '../Tutorial';
import { FEATURES } from '../../game/features';
import { LUCKY_SLOTS, luckySlots, assignCharm, autoPlaceCharms } from '../../game/challenges';
import { RARITIES, RARITY_ORDER, charmColor, charmLabel, charmName, charmPct, charmText, charmsOn, type LuckyCharm } from '../../game/luckyCharms';
import { TABLE_DECK_COUNT, charmSummary } from '../../game/tables';
import type { TableState } from '../../game/state';
import { charmArt } from '../art/charmArt';
import { RewardBoxModal } from '../RewardBoxModal';
import { autoOwned, forgeOwned, forgeable, forgeCharms, forgeResult, FORGE_COST, AUTO_KINDS, type AutoKind } from '../../game/prestigePerks';

interface Deps {
  state: GameState;
  purchases: Purchases;
  saveSystem: SaveSystem;
}

/** Out here, not inside ManagePanel: the first draw can be the ledger page, which
 *  needs these before a const further down the function would exist. */
const AUTO_LABEL: Record<AutoKind, [string, string]> = {
  tips: ['TIP RUNS', 'Floor Manager empties full tip jars'],
  decks: ['DECK BUYER', 'Floor Manager buys the cheapest deck when it costs ≤ 25% of your cash'],
  pit: ['PIT BOSS RUNS', 'Starts his jobs, opens boxes, places charms'],
  tables: ['FLOOR EXPANSION', 'Casino Manager buys the next table as soon as you can afford it'],
  shop: ['SHOP STEWARD', 'Buys Pro Shop upgrades costing ≤ 50% of your cash'],
  upgrades: ['RENOVATIONS', 'Upgrades full tables, same type as before, at ≤ 50% of your cash'],
};

/** The page showing (kept while you visit other tabs). */
let page: OfficePage = 'cash';
const PAGE_EVENT = 'fx:office-page';
/** Turn the office to a page, whether or not the Manage tab is open. */
export function openOfficePage(to: OfficePage): void {
  page = to;
  document.dispatchEvent(new Event(PAGE_EVENT));
}

export function ManagePanel(deps: Deps): HTMLElement {
  const { state, purchases, saveSystem } = deps;

  // Platinum opens once every hand has been found; before that the office only
  // holds the Pit Boss's Lucky Charms.
  const plat = state.platinumUnlocked;
  const pages = plat ? segmented<OfficePage>('Back Office pages', [
    { id: 'cash', label: 'CASH OUT' },
    { id: 'talents', label: 'TALENT LEDGER' },
    { id: 'charms', label: 'LUCKY CHARMS' },
  ], openOfficePage) : null;
  const front = PaneFront({
    theme: 'office',
    tools: [pages?.el ?? null],
    title: 'THE BACK OFFICE',
    sub: plat
      ? 'Put your Lucky Charms on tables, and cash out your run for platinum chips to spend on the Talent Ledger.'
      : 'Your Lucky Charms from Pit Boss Jobs. Put them on tables to boost their payouts. There is more to this office once you find every poker hand.',
    purses: plat
      ? [
        { label: 'READY TO CASH OUT', icon: '♛', tone: 'silver' },
        { label: 'PLATINUM BANKED', icon: '♛', tone: 'chip' },
        { label: 'INCOME BOOST', icon: '×', tone: 'gold' },
      ]
      : [
        { label: 'LUCKY CHARMS', icon: '♣', tone: 'mint' },
        { label: 'ON TABLES', icon: '▣', tone: 'gold' },
        { label: 'BOXES TO OPEN', icon: '?', tone: 'chip' },
      ],
  });
  const host = h('div', { class: 'fx-pane__host' });
  const root = h('div', { class: 'view fx-pane view--manage' }, front.el, host);

  const pending = (): number => state.platinumPending;

  /** Share of this round's book that's filled. */
  function bookShare(): number {
    const { discovered, total } = collectionTotals(state.handCollection);
    return discovered / total;
  }

  // ── Lucky Charms ─────────────────────────────────────────────────────
  const rarityRank = (c: LuckyCharm): number => RARITY_ORDER.indexOf(c.rarity);
  const sortCharms = (a: LuckyCharm, b: LuckyCharm): number => rarityRank(b) - rarityRank(a) || a.id - b.id;
  function charmChip(c: LuckyCharm, removable: boolean): HTMLElement {
    const d = RARITIES[c.rarity];
    return h('div', { class: `fx-charm is-${c.rarity}`, dataset: { charm: String(c.id) }, style: { '--rc': d.color, '--hc': charmColor(c.target) }, title: `${d.label} ${charmName(c)} · ${charmText(c)} on its table` },
      charmArt(c.target),
      h('span', { class: 'fx-charm__txt' },
        h('b', {}, charmLabel(c.target)),
        h('span', { class: 'fx-charm__pct' }, charmPct(c), h('small', {}, d.label.toUpperCase()))),
      removable ? h('button', { class: 'fx-charm__x', type: 'button', title: 'Take it off this table', aria: { label: `Take the ${charmName(c)} off this table` }, dataset: { unassign: String(c.id) } }, '✕') : null,
    );
  }

  /** What a table already does best, so you can match charms to it. */
  const tableStyle = (t: TableState): string =>
    [payoutText(t), charmSummary(t.charms)].filter(Boolean).join(' · ');

  function charmsBoard(): HTMLElement {
    const boxes = state.pit.boxes;
    const free = state.pit.charms.filter((c) => c.tableId === null).sort(sortCharms);
    const openSlots = state.tables.reduce((n, t) => n + Math.max(0, luckySlots(state, t.id) - charmsOn(state, t.id).length), 0);
    const tables = state.tables.map((t) => {
      const on = charmsOn(state, t.id).sort(sortCharms);
      return h('div', { class: 'fx-ltable fx-tagbox' + (on.length ? ' is-on' : '') },
        boxTag(`TABLE ${t.id}`),
        h('div', { class: 'fx-ltable__head' }, h('span', {}, tableStyle(t) || 'nothing extra yet')),
        h('div', { class: 'fx-ltable__slots' },
          ...on.map((c) => charmChip(c, true)),
          ...Array.from({ length: Math.max(0, luckySlots(state, t.id) - on.length) }, () => h('div', { class: 'fx-ltable__empty' }, 'EMPTY SLOT')),
        ),
      );
    });
    const tableOptions = (c: LuckyCharm): HTMLElement => h('select', { class: 'fx-charm__pick', dataset: { assign: String(c.id) }, aria: { label: 'Put this charm on a table' } },
      h('option', { value: '' }, 'PUT ON TABLE…'),
      ...state.tables.map((t) => {
        const full = charmsOn(state, t.id).length >= luckySlots(state, t.id);
        const style = tableStyle(t);
        return h('option', { value: String(t.id), disabled: full }, `Table ${t.id}${style ? ` · ${style}` : ''}${full ? ' (full)' : ''}`);
      }),
    );
    return h('div', { class: 'fx-lucky' },
      h('div', { class: 'fx-lucky__top' },
        boxes
          ? h('div', { class: 'fx-lucky__boxes fx-tagbox' },
            boxTag('REWARD BOXES'),
            h('i', { class: 'fx-boxicon is-gold', aria: { hidden: 'true' } }),
            h('span', {}, `${boxes} to open`),
            h('button', { class: 'fx-hire__yes', type: 'button', dataset: { openBoxes: '1' } }, 'OPEN'))
          : h('div', { class: 'fx-lucky__boxes is-empty' }, h('span', {}, 'No boxes to open. Finish a Pit Boss Job to win one.')),
        free.length && openSlots
          ? h('button', { class: 'fx-lucky__auto', type: 'button', dataset: { auto: '1' }, title: 'Fill empty slots, each charm on the table where it earns the most' }, 'AUTO-PLACE BEST')
          : null,
      ),
      forgeOwned(state) ? forgeBar() : null,
      h('div', { class: 'fx-lucky__cols' },
        h('div', { class: 'fx-lucky__inv fx-tagbox fx-tagbox--mint' },
          boxTag(`NOT ON A TABLE (${free.length})`),
          free.length
            ? h('div', { class: 'fx-lucky__list' }, ...free.map((c) => h('div', { class: 'fx-lucky__row' }, charmChip(c, false), tableOptions(c))))
            : h('p', { class: 'fx-lucky__none' }, state.pit.charms.length ? 'Every charm is on a table.' : 'No charms yet. Open a reward box to get one.'),
        ),
        h('div', { class: 'fx-lucky__tables' },
          h('small', { class: 'fx-lucky__cap' }, 'TABLES · BUY MORE SLOTS PER TABLE IN THE SHOP'),
          h('div', { class: 'fx-lucky__grid' }, ...tables),
        ),
      ),
    );
  }

  /** Charm Forge: 3 free charms of a rarity → 1 of the next rarity. */
  function forgeBar(): HTMLElement {
    return h('div', { class: 'fx-forge fx-tagbox' },
      boxTag('⚒ CHARM FORGE'),
      h('span', { class: 'fx-forge__hint' }, `${FORGE_COST} spare charms → 1 of the next rarity, for the same hand or suit as one of them`),
      h('div', { class: 'fx-forge__row' }, ...RARITY_ORDER.filter((r) => forgeResult(r)).map((r) => {
        const free = forgeable(state, r);
        const have = free.length;
        const melts = free.slice(0, FORGE_COST).map((c) => charmLabel(c.target)).join(', ');
        const next = forgeResult(r)!;
        return h('button', {
          class: 'fx-forge__btn', type: 'button', disabled: have < FORGE_COST, dataset: { forge: r },
          style: { '--rc': RARITIES[r].color, '--nc': RARITIES[next].color },
          title: have < FORGE_COST ? `Need ${FORGE_COST} free ${RARITIES[r].label} charms (you have ${have})` : `Forge ${FORGE_COST} ${RARITIES[r].label} (${melts}) into 1 ${RARITIES[next].label}`,
        }, h('span', {}, `${FORGE_COST}× ${RARITIES[r].label.toUpperCase()}`), h('i', { aria: { hidden: 'true' } }, '→'), h('b', {}, RARITIES[next].label.toUpperCase()), h('small', {}, have < FORGE_COST ? `${have} free` : `Melts ${melts}`));
      })),
    );
  }

  function lockedOffice(): HTMLElement {
    return h('div', { class: 'fx-lucky__locked' },
      h('span', { class: 'fx-lucky__what', aria: { hidden: 'true' } }, MYSTERY_ICON),
      h('div', {},
        h('b', {}, MYSTERY_NAME),
        h('span', {}, `🔒 ${cashOutHint()}`)),
    );
  }

  /** Share of Hand Upgrade tiers a cash-out leaves, in percent. */
  const keepPct = (): number => Math.round(handKeep(state.angel.levels) * 100);

  const isFull = (t: TableState): boolean => t.lines.length >= TABLE_DECK_COUNT;
  /** "Table 3 · LV2 · full · Flush ×3", for the Moving Day picker. */
  const tableLine = (t: TableState): string =>
    [`Table ${t.id}`, `LV${t.charms.length + 1}`, isFull(t) ? 'full' : 'not full yet', tableStyle(t)].filter(Boolean).join(' · ');

  /** Moving Day: pick the table that comes along. */
  function movingBox(): HTMLElement {
    const pick = chosenTable(state);
    return h('div', { class: 'fx-desk__move fx-tagbox fx-tagbox--gold' },
      boxTag('BRING A TABLE'),
      h('select', { class: 'fx-charm__pick', dataset: { keepTable: '1' }, aria: { label: 'Table to bring into the next run' } },
        ...state.tables.map((t) => h('option', { value: String(t.id), selected: t.id === pick.id }, tableLine(t)))),
      h('span', {}, movingTable(state)
        ? 'Opens your next run as Table 1, as it stands now.'
        : `Comes along when a cash-out pays ♛ ${KEEP_TABLE_CHIPS} or more.`));
  }

  /** Reasons to keep this run going: 10 tables, and the two-round rule coming up. */
  function stayBox(): HTMLElement | null {
    const outs = state.angel.cashOuts ?? 0;
    const lines = [
      tenTablesHint(state),
      outs === TWO_ROUND_CASH_OUTS - 1 ? `After your next cash-out, a run needs every hand found ${roundsNeeded(outs + 1)} times before it can be cashed out.` : null,
    ].filter((x) => x !== null);
    return lines.length
      ? tagBox('BEFORE YOU GO', 'gold', ...lines.map((x) => h('p', { class: 'fx-desk__stay' }, x)))
      : null;
  }

  /** The House Rule this run is under, and the one the next run starts with. */
  function ruleBox(): HTMLElement | null {
    const { active, next } = state.house;
    if (!houseRulesOpen(state) || !(active || next)) return null;
    return tagBox('HOUSE RULES', 'plum',
      active ? h('p', { class: 'fx-desk__stay' }, `This run: ${RULES[active].name}. Cash out to beat it, for ${RULE_CHIPS} extra platinum and this for good: ${RULES[active].reward}.`) : null,
      next ? h('p', { class: 'fx-desk__stay' }, `Next run: ${RULES[next].name}. ${RULES[next].rule}`) : null);
  }

  function cashDesk(): HTMLElement {
    const p = pending();
    const eff = computeAngelEffects(state.angel.levels, state.angel.angelsLifetime);
    const after = computeAngelEffects(state.angel.levels, state.angel.angelsLifetime + p);
    return h('div', { class: 'fx-desk' },
      h('div', { class: 'fx-desk__main' },
        h('div', { class: 'fx-desk__chip', aria: { hidden: 'true' } }, '♛'),
        h('div', { class: 'fx-desk__copy' },
          h('b', { class: 'fx-desk__big' }, p > 0 ? `+${formatShort(p)} PLATINUM` : 'NOTHING TO CASH OUT YET'),
          h('span', {}, p > 0
            ? `Income ×${eff.incomeMult.toFixed(2)} → ×${after.incomeMult.toFixed(2)} after cashing out.`
            : `Find every poker hand ${state.roundsNeeded > 1 ? `${state.roundsNeeded} times ` : ''}this run to cash out.${state.roundsNeeded > 1 && state.runRounds ? ` ${state.runRounds} of ${state.roundsNeeded} done.` : ''}${state.runBonusChips ? ` ♛ ${state.runBonusChips} from bounties ${state.runBonusChips === 1 ? 'is' : 'are'} waiting.` : ''}`),
          p > 0 && (state.runBonusChips || ruleChips(state)) ? h('span', {}, [
            `Rounds +${p - state.runBonusChips - ruleChips(state)} ♛`,
            state.runBonusChips ? `${bountiesPaid(state) * BOUNTY_CHIPS === state.runBonusChips ? 'Bounties' : 'Bounties and extras'} +${state.runBonusChips} ♛` : '',
            ruleChips(state) ? `House Rule +${ruleChips(state)} ♛` : '',
          ].filter(Boolean).join(' · ')) : null,
          h('span', { class: 'fx-prod__meter' },
            h('span', { class: 'fx-prod__meter-bar' }, h('span', { class: 'fx-prod__meter-fill fx-desk__fill' })),
            h('span', { class: 'fx-prod__meter-text fx-desk__next' }, '')),
        ),
        h('button', { class: 'fx-desk__btn', type: 'button', disabled: p <= 0, dataset: { cashout: '1' } },
          p > 0 ? `CASH OUT · +${formatShort(p)} ♛` : 'NOT YET'),
      ),
      h('div', { class: 'fx-desk__count fx-tagbox fx-tagbox--silver' },
        boxTag(`CASH-OUTS: ${state.angel.cashOuts ?? 0}`),
        h('span', {}, state.angel.angelsBanked > 0
          ? `You have ♛ ${formatShort(state.angel.angelsBanked)} to spend on the Talent Ledger.`
          : 'Platinum buys permanent talents on the Talent Ledger.'),
        h('button', { class: 'fx-desk__go', type: 'button', dataset: { page: 'talents' } }, 'TALENT LEDGER ▶'),
        h('button', { class: 'fx-desk__go', type: 'button', dataset: { cashTour: '1' } }, 'SHOW ME AGAIN')),
      ruleBox(),
      stayBox(),
      keepTableOwned(state) ? movingBox() : null,
      h('div', { class: 'fx-desk__lists' },
        tagBox('RESETS', 'red', h('span', {}, `Cash, tables, decks, table upgrades, shop upgrades,${FEATURES.consumables ? ' consumables,' : ''} staff, ${handUpgradesOn(state) ? `this run's Hands book, and ${100 - keepPct()}% of your Hand Upgrade tiers` : 'and this run\'s Hands book'}`)),
        tagBox('YOU KEEP', 'green', h('span', {}, 'Platinum, talents, ' + (movingTable(state) ? `Table ${chosenTable(state).id}, ` : '') + 'Lucky Charms (they come off the tables), achievements, mastered hands, ' + (payTablesUnlocked(state) ? 'pay tables, ' : '') + (FEATURES.chips ? 'chips, ' : '') + (handUpgradesOn(state) ? `archive, and ${keepPct()}% of your Hand Upgrade tiers` : 'and archive'))),
      ),
    );
  }

  const view = liveRender({
    state, root, host,
    key: () => JSON.stringify([
      plat ? [page, pending(), state.runBonusChips, state.runRounds, talentLedgerKey(state), keepTableOwned(state) ? [state.keepTableId, chosenTable(state).id, state.tables.map(isFull)] : 0] : 0,
      state.pit.charms.map((c) => [c.id, c.tableId]), state.tables.map((t) => [t.doubler, t.doublerLevel, t.charms]), state.pit.boxes, state.tables.length, state.staffMet.casino, state.pit.slotsBought, state.tables.map((t) => t.luckySlots),
      state.angel.cashOuts ?? 0, state.autoDesk, state.house,
    ]),
    render: () => {
      if (plat && page === 'cash') return cashPage();
      if (plat && page === 'talents') return talentPage();
      return [charmsShelf(), ...(plat ? [] : [shelf({ slug: 'office', title: MYSTERY_NAME, body: lockedOffice(), layout: 'free' })])];
    },
    live: () => {
      if (!plat) {
        const on = state.pit.charms.filter((c) => c.tableId !== null).length;
        front.setPurse(0, String(state.pit.charms.length));
        front.setPurse(1, String(on));
        front.setPurse(2, String(state.pit.boxes));
        return;
      }
      liveOffice();
    },
  });

  function charmsShelf(): HTMLElement {
    return shelf({
      slug: 'lucky', title: 'Lucky Charms',
      blurb: `Won from Pit Boss reward boxes. Each makes one hand or one suit pay more on its table. Match them to what a table does best and they multiply. Each table holds ${LUCKY_SLOTS} or more (Lucky Slot in the Shop adds one).`,
      badge: state.pit.charms.length ? `${state.pit.charms.length} CHARM${state.pit.charms.length === 1 ? '' : 'S'}` : null,
      body: charmsBoard(), layout: 'free',
    });
  }
  function cashPage(): HTMLElement[] {
    return [shelf({ slug: 'office', title: 'Cash Out', blurb: 'Bank your run: the run starts over, platinum and talents stay for good.', body: cashDesk(), layout: 'free' })];
  }
  function talentPage(): HTMLElement[] {
    const owned = AUTO_KINDS.filter((k) => autoOwned(state, k));
    return [
      TalentLedger({ state, purchases }),
      ...(owned.length ? [shelf({ slug: 'office', title: 'Automation', blurb: 'Switch the automation talents you own on or off. To stop buying for one table, use AUTO-BUY at the table or in the Quick Shop.', body: autoToggles(owned), layout: 'free' })] : []),
    ];
  }

  function autoToggles(owned: AutoKind[]): HTMLElement {
    return h('div', { class: 'fx-auto-desk' }, ...owned.map((k) => {
      const on = state.autoDesk[k];
      return h('button', { class: `fx-auto-desk__btn${on ? ' is-on' : ''}`, type: 'button', aria: { pressed: String(on) }, dataset: { autoToggle: k } },
        h('i', { aria: { hidden: 'true' } }),
        h('span', {}, h('b', {}, AUTO_LABEL[k][0]), h('small', {}, AUTO_LABEL[k][1])),
        h('em', {}, on ? 'ON' : 'OFF'));
    }));
  }
  function liveOffice(): void {
    {
      const ready = talentsReady(purchases);
      const boxes = state.pit.boxes;
      pages?.sync(page, {
        cash: pending() > 0 ? `CASH OUT (+${formatShort(pending())} ♛)` : 'CASH OUT',
        talents: ready ? `TALENT LEDGER (${ready})` : 'TALENT LEDGER',
        charms: boxes ? `LUCKY CHARMS (${boxes} BOX${boxes === 1 ? '' : 'ES'})` : 'LUCKY CHARMS',
      });
      const eff = computeAngelEffects(state.angel.levels, state.angel.angelsLifetime);
      front.setPurse(0, formatShort(pending()));
      front.setPurse(1, formatShort(state.angel.angelsBanked), `Lifetime: ${formatShort(state.angel.angelsLifetime)}`);
      front.setPurse(2, `×${eff.incomeMult.toFixed(2)}`, `Includes +${Math.round(eff.bankedBonus * 100)}% from platinum earned (+${Math.round(ANGEL_CONFIG.BONUS_PER_CHIP * 100)}% per chip, ever)`);
      const next = state.nextRoundChips;
      const share = next ? bookShare() : 1;
      const goal = state.roundsNeeded > 1 && !state.runComplete ? ` of ${state.roundsNeeded}` : '';
      const fill = host.querySelector<HTMLElement>('.fx-desk__fill');
      if (fill) fill.style.width = `${Math.floor(share * 100)}%`;
      const txt = host.querySelector<HTMLElement>('.fx-desk__next');
      const t = next
        ? `Round ${state.runRounds + 1}${goal}: ${(Math.floor(share * 1000) / 10).toFixed(1)}% of hands found · finish it for +${next} ♛`
        : 'Your first run pays 1 ♛. After that, every round pays 1.';
      if (txt && txt.textContent !== t) txt.textContent = t;
    }
  }

  host.addEventListener('change', (e) => {
    const keep = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-keep-table]');
    if (keep) { state.keepTableId = Number(keep.value); state.markChanged(); return; }
    const sel = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-assign]');
    if (!sel || !sel.value) return;
    assignCharm(state, Number(sel.dataset.assign), Number(sel.value));
  });
  host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const un = t.closest<HTMLElement>('[data-unassign]');
    if (un) { assignCharm(state, Number(un.dataset.unassign), null); return; }
    if (t.closest('[data-auto]')) { autoPlaceCharms(state); return; }
    const tog = t.closest<HTMLElement>('[data-auto-toggle]');
    if (tog) { const k = tog.dataset.autoToggle as AutoKind; state.autoDesk[k] = !state.autoDesk[k]; state.markChanged(); return; }
    const fg = t.closest<HTMLButtonElement>('[data-forge]');
    if (fg && !fg.disabled) {
      const made = forgeCharms(state, fg.dataset.forge as LuckyCharm['rarity']);
      if (made) state.events.emit('toast', { message: `⚒ FORGED · ${RARITIES[made.rarity].label.toUpperCase()} · ${charmText(made)}`, variant: 'success' });
      return;
    }
    if (t.closest('[data-open-boxes]')) {
      if (!document.querySelector('.fx-case')) document.body.appendChild(RewardBoxModal({ state }));
      return;
    }
    if (t.closest('[data-cash-tour]')) { startCashOutTour(state, true); return; }
    const go = t.closest<HTMLElement>('[data-page]');
    if (go) { openOfficePage(go.dataset.page as OfficePage); return; }
    const pick = t.closest<HTMLElement>('[data-talent]');
    if (pick) {
      const id = pick.dataset.talent!;
      selectTalent(id);
      view.refresh();
      // The page was redrawn: keep keyboard focus on the same talent.
      host.querySelector<HTMLElement>(`[data-talent="${id}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (t.closest('[data-talent-more]')) {
      toggleTalentEntry();
      view.refresh();
      host.querySelector<HTMLElement>('[data-talent-more]')?.focus({ preventScroll: true });
      return;
    }
    const learn = t.closest<HTMLButtonElement>('[data-learn]');
    if (learn && !learn.disabled) {
      const id = learn.dataset.learn!;
      if (purchases.buyAngelUpgrade(id)) {
        host.querySelector(`[data-talent="${id}"]`)?.classList.add('is-flash');
        // LEARN is drawn twice (page and phone slip): focus the one showing.
        [...host.querySelectorAll<HTMLElement>('[data-learn]:not(:disabled)')].find((b) => b.offsetParent)?.focus({ preventScroll: true });
      }
      return;
    }
    const rs = t.closest<HTMLButtonElement>('[data-talent-reset]');
    if (rs && !rs.disabled) {
      const c = purchases.canResetTalents();
      const again = talentsWorth(state.angel.levels);
      if (c.ok && confirm(
        `Reset all your talents for ${TALENT_RESET_FEE} platinum?\n\n` +
        `Every talent is unlearned and you get back the ${c.refund} platinum you paid for them. After the ${TALENT_RESET_FEE} platinum fee you'll have ${c.after} to spend.\n` +
        (again > c.refund ? `You got some of them cheaper: learning them all again costs ${again}.\n` : '') +
        (state.tables.length > TABLE_CAP_BASE ? `\nYour ${state.tables.length} tables stay open for this run. Learn ${ANGEL_UPGRADES.more_tables!.name} again to have room for them in the next one.\n` : '') +
        '\nYour bonus for platinum earned stays too.',
      ) && purchases.resetTalents()) {
        selectTalent('more_tables');
        view.refresh();
        saveSystem.save();
      }
      return;
    }
    const co = t.closest<HTMLButtonElement>('[data-cashout]');
    if (co && !co.disabled) {
      const p = pending();
      if (p > 0 && confirm(
        `Cash out for ${p} platinum chip${p === 1 ? '' : 's'}?\n\n` +
        (state.offers.invest ? `The Investor still has ${formatMoney(state.offers.invest.stake)} of yours. Cash out now and you won't get it back.\n\n` : '') +
        'This resets your run (cash, tables, decks, shop upgrades), and the Hands book starts again from empty.\n' +
        (handUpgradesOn(state) ? `Hand Upgrades drop to ${keepPct()}% of their tiers.\n` : 'It earns the Cashed Out achievement, which unlocks Hand Upgrades.\n') +
        (tenTablesHint(state) ? `\n${tenTablesHint(state)}\n\n` : '') +
        (movingTable(state) ? `Table ${chosenTable(state).id} comes with you.\n` : '') +
        'Platinum, talents, achievements and lifetime stats are kept.' +
        (state.house.next ? `\n\nYour next run is played under a House Rule: ${RULES[state.house.next].name}.` : ''),
      )) {
        purchases.cashOut();
        saveSystem.save();
        // Straight to the ledger: there are chips to spend.
        openOfficePage('talents');
      }
    }
  });

  const pager = phonePager(root, { id: 'manage', shelves: { lucky: ['♣', 'CHARMS'], office: plat ? ['♛', 'CASH OUT'] : [MYSTERY_ICON, MYSTERY_NAME] } });
  const onPage = (): void => { view.refresh(); root.scrollTop = 0; pager.reset(); };
  document.addEventListener(PAGE_EVENT, onPage);
  (root as { __cleanup?: () => void }).__cleanup = () => { view.off(); pager.off(); document.removeEventListener(PAGE_EVENT, onPage); };
  return root;
}
