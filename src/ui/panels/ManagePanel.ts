/**
 * ManagePanel: "The Back Office", in the signs-and-lines frame the Shop has
 * (ui/storefront.ts).
 *
 *   CASH OUT        what the run has earned, and the button
 *   TABLES          one line per table with its Lucky Charms; boxes to open
 *   CHARMS          charms not on a table, and the Charm Forge
 *   TALENT LEDGER   the platinum skill tree in an open book (TalentLedger.ts)
 *   KEEP & LOSE     apart from the rest, at the bottom: what a cash-out takes
 *
 * TABLES and CHARMS come with the Pit Boss (6 tables). The others open the
 * first time every hand is found; until then a "?" stands in for them.
 *
 * On phones a table's line opens as a pop-up to change its charms
 * (compactCards). Look: styles/back-office.css.
 *
 * Rebuilds only when something on screen changes (never mid-click).
 */
import { MYSTERY_ICON, MYSTERY_NAME, andTables, cashOutHint, openMoreTables, tenTablesHint } from '../../game/mysteries';
import { collectionTotals } from '../../game/handCollection';
import { KEEP_TABLE_CHIPS, chosenTable, keepTableOwned, movingTable } from '../../game/keptTable';
import { handTiersAtStake } from '../../game/visitors';
import { payTablesUnlocked } from '../../game/payTables';
import { BOUNTY_CHIPS, bountiesPaid } from '../../game/bounties';
import { RULES, RULE_CHIPS, houseRulesOpen, ruleChips } from '../../game/houseRules';
import { GameState, payoutText } from '../../game/state';
import { Purchases } from '../../game/purchase';
import { SaveSystem } from '../../game/saveSystem';
import { h } from '../../utils/dom';
import { boxTag, tagBox } from '../tagBox';
import { Storefront, storeSection, type SectionSign } from '../storefront';
import { ask } from '../Ask';
import { formatMoney, formatShort } from '../../utils/format';
import {
  ANGEL_CONFIG,
  TWO_ROUND_CASH_OUTS,
  roundsNeeded,
  computeAngelEffects,
  handKeep,
  ANGEL_UPGRADES, TABLE_CAP_BASE, TALENT_RESET_FEE, talentsWorth,
} from '../../game/angelPrestige';
import { compactCards, liveRender } from '../paneKit';
import { startCashOutTour } from '../CashOutTour';
import { kingNext, kingNow, kingsLearned, pickKing, type KingId } from '../../game/talentFx';
import { TalentLedger, talentLedgerKey, talentLevels, talentsReady, selectTalent, toggleTalentEntry } from '../TalentLedger';
import type { OfficePage } from '../Tutorial';
import { FEATURES } from '../../game/features';
import { LUCKY_SLOTS, luckySlots, assignCharm, autoPlaceCharms } from '../../game/challenges';
import { RARITIES, RARITY_ORDER, charmColor, charmLabel, charmName, charmPct, charmText, charmsOn, type LuckyCharm } from '../../game/luckyCharms';
import { TABLE_DECK_COUNT, charmSummary } from '../../game/tables';
import type { TableState } from '../../game/state';
import { charmArt } from '../art/charmArt';
import { officeArt } from '../art/officeArt';
import { talentArt } from '../art/talentArt';
import { charmChip, sortCharms } from '../charmChip';
import { RewardBoxModal } from '../RewardBoxModal';
import { forgeOwned, forgeable, forgeCharms, forgeResult, FORGE_COST } from '../../game/prestigePerks';

interface Deps {
  state: GameState;
  purchases: Purchases;
  saveSystem: SaveSystem;
}

/** The section to open, until the tab is there to open it. */
let wanted: OfficePage | null = null;
const PAGE_EVENT = 'fx:office-page';
/** Turn the office to a section, whether or not the Manage tab is open. */
export function openOfficePage(to: OfficePage): void {
  wanted = to;
  document.dispatchEvent(new Event(PAGE_EVENT));
}
/** The spare charm to turn to, next time CHARMS is drawn. */
let spareWanted: number | null = null;
export function showSpareCharm(id: number): void { spareWanted = id; }
/** Sections are named apart from the Shop's, which has a TABLES of its own. */
const slugOf = (p: OfficePage): string => `mg-${p}`;

/** Spare charms that are exactly alike. */
interface CharmStack { charm: LuckyCharm; ids: number[] }

const CHARMS_BLURB = 'Each charm makes one hand or one suit pay more on its table. Match them to what a table does best and they multiply.';

export function ManagePanel(deps: Deps): HTMLElement {
  const { state, purchases, saveSystem } = deps;

  // Platinum opens once every hand has been found; before that the office only
  // holds the Pit Boss's Lucky Charms.
  const plat = (): boolean => state.platinumUnlocked;
  const store = Storefront({
    id: 'manage', cls: 'fx-pane view--manage', title: 'THE BACK OFFICE', label: 'Back Office',
    onOpen: () => view.refresh(true),
  });
  const { root, counter: host } = store;
  if (wanted) store.startOn(slugOf(wanted));
  wanted = null;

  const pending = (): number => state.platinumPending;

  /** Share of this round's book that's filled. */
  function bookShare(): number {
    const { discovered, total } = collectionTotals(state.handCollection);
    return discovered / total;
  }

  // ── Lucky Charms ─────────────────────────────────────────────────────
  /** What a table already does best, so you can match charms to it. */
  const tableStyle = (t: TableState): string =>
    [payoutText(t), charmSummary(t.charms)].filter(Boolean).join(' · ');

  const spareCharms = (): LuckyCharm[] => state.pit.charms.filter((c) => c.tableId === null).sort(sortCharms);
  const openSlotsAt = (t: TableState): number => Math.max(0, luckySlots(state, t.id) - charmsOn(state, t.id).length);
  /** There is a spare charm and a slot for it. */
  const canAutoPlace = (): boolean => state.pit.charms.some((c) => c.tableId === null) && state.tables.some((t) => openSlotsAt(t) > 0);
  const tablePicker = (c: LuckyCharm): HTMLElement => h('select', { class: 'fx-srow__pick', dataset: { assign: String(c.id) }, aria: { label: `Put the ${charmName(c)} on a table` } },
    h('option', { value: '' }, 'PUT ON TABLE…'),
    ...state.tables.map((t) => {
      const full = openSlotsAt(t) === 0;
      const style = tableStyle(t);
      return h('option', { value: String(t.id), disabled: full }, `Table ${t.id}${style ? ` · ${style}` : ''}${full ? ' (full)' : ''}`);
    }),
  );

  /** Charms that are exactly alike share a line. */
  function charmStacks(list: LuckyCharm[]): CharmStack[] {
    const by = new Map<string, CharmStack>();
    for (const c of list) {
      const key = `${c.rarity} ${c.target}`;
      const same = by.get(key);
      if (same) same.ids.push(c.id); else by.set(key, { charm: c, ids: [c.id] });
    }
    return [...by.values()];
  }

  /** A table's line: its charms, with room for more. Phones show the charms as
   *  pictures, and a tap opens the line as a pop-up to change them. */
  function tableRow(t: TableState, spares: CharmStack[]): HTMLElement {
    const on = charmsOn(state, t.id).sort(sortCharms);
    const empty = openSlotsAt(t);
    const slots = on.length + empty;
    return h('div', {
      class: `fx-ltable${on.length ? ' is-on' : ''}${slots > 2 ? ' is-many' : ''}`, dataset: { table: String(t.id) },
    },
      boxTag(`TABLE ${t.id}`),
      h('b', { class: 'fx-ltable__n', aria: { hidden: 'true' } }, String(t.id)),
      h('div', { class: 'fx-ltable__head' }, h('span', {}, tableStyle(t) || 'plain table')),
      h('button', {
        class: 'fx-ltable__mini', type: 'button',
        aria: { label: `Table ${t.id}: ${on.length} of ${slots} charm slots used. Open to change them` },
      },
        ...on.map((c) => h('span', { style: { '--rc': RARITIES[c.rarity].color, '--hc': charmColor(c.target) } },
          charmArt(c.target), slots > 2 ? null : h('b', {}, charmPct(c)))),
        ...Array.from({ length: empty }, () => h('span', { class: 'is-empty' }, '+'))),
      h('div', { class: 'fx-ltable__slots' },
        ...on.map((c) => charmChip(c, true)),
        ...Array.from({ length: empty }, () => spares.length
          ? h('select', { class: 'fx-ltable__add', dataset: { addTo: String(t.id) }, aria: { label: `Add a charm to table ${t.id}` } },
            h('option', { value: '' }, slots > 2 ? '+ ADD' : '+ ADD A CHARM'),
            ...spares.map(({ charm, ids: { length: n } }) => h('option', { value: String(charm.id) }, `${charmLabel(charm.target)} ${charmPct(charm)} · ${RARITIES[charm.rarity].label}${n > 1 ? ` (${n})` : ''}`)))
          : h('div', { class: 'fx-ltable__empty' }, 'EMPTY SLOT'))),
    );
  }

  /** A spare charm's line: PLACE (phones: the whole line) opens the list of tables. */
  const spareRow = ({ charm: c, ids }: CharmStack): HTMLElement =>
    h('div', { class: 'fx-srow', dataset: { charms: ids.join(' ') }, style: { '--rc': RARITIES[c.rarity].color, '--hc': charmColor(c.target) }, title: charmText(c) },
      charmArt(c.target),
      h('div', { class: 'fx-srow__txt' },
        h('b', {}, charmLabel(c.target), ids.length > 1 ? h('em', {}, ` ×${ids.length}`) : null),
        h('span', {}, charmPct(c), h('small', {}, RARITIES[c.rarity].label))),
      h('span', { class: 'fx-srow__put' }, 'PLACE'),
      tablePicker(c));

  function tablesSection(open: boolean): HTMLElement {
    const boxes = state.pit.boxes;
    const spares = charmStacks(spareCharms());
    return storeSection({
      slug: slugOf('tables'), title: 'Tables', open,
      head: [
        boxes
          ? h('button', { class: 'fx-lucky__boxes', type: 'button', dataset: { openBoxes: '1' } }, `OPEN ${boxes} BOX${boxes === 1 ? '' : 'ES'}`)
          : h('div', { class: 'fx-lucky__boxes is-empty' }, 'Pit Boss Jobs win boxes'),
        h('button', {
          class: 'fx-lucky__auto', type: 'button', dataset: { auto: '1' }, disabled: !canAutoPlace(),
          title: 'Fill empty slots, each charm on the table where it earns the most',
        }, 'AUTO-PLACE BEST'),
      ],
      body: h('div', { class: 'fx-store__rows fx-ltables' }, ...state.tables.map((t) => tableRow(t, spares))),
      about: `${CHARMS_BLURB} Each table holds ${LUCKY_SLOTS} or more (Lucky Slot in the Shop adds one).`,
    });
  }

  // Spare charms turn in pages when there are more kinds than lines.
  let sparePage = 0;
  let spareRoom = 8;
  /** As many lines to a page as the room takes. */
  function fitSpares(): void {
    const rows = host.querySelector<HTMLElement>('.fx-shelf:not([hidden]) > .fx-srows');
    if (!rows?.clientHeight) return;
    const style = getComputedStyle(rows);
    const gap = parseFloat(style.rowGap) || 0;
    const line = parseFloat(style.getPropertyValue('--line-h')) || 40;
    const cols = style.gridTemplateColumns.split(' ').length;
    const n = Math.max(3, Math.floor((rows.clientHeight + gap) / (line + gap))) * cols;
    if (n === spareRoom) { spareWanted = null; return; }
    spareRoom = n;
    view.refresh();
  }
  function charmsSection(open: boolean): HTMLElement {
    const stacks = charmStacks(spareCharms());
    const at = spareWanted === null ? -1 : stacks.findIndex((s) => s.ids.includes(spareWanted!));
    if (at >= 0) sparePage = Math.floor(at / spareRoom);
    const pages = Math.max(1, Math.ceil(stacks.length / spareRoom));
    sparePage = Math.min(sparePage, pages - 1);
    const turn = (by: number, label: string, arrow: string): HTMLElement => h('button', {
      class: 'fx-vault__turn', type: 'button', aria: { label }, disabled: sparePage + by < 0 || sparePage + by >= pages, dataset: { spares: String(by) },
    }, arrow);
    const el = storeSection({
      slug: slugOf('charms'), title: 'Charms', open,
      body: h('div', { class: 'fx-store__rows fx-srows' }, ...(stacks.length
        ? stacks.slice(sparePage * spareRoom, (sparePage + 1) * spareRoom).map(spareRow)
        : [h('p', { class: 'fx-lucky__none' }, state.pit.charms.length ? 'Every charm is on a table.' : 'No charms yet. Finish a Pit Boss Job to win a reward box, and open it to get one.')])),
      about: CHARMS_BLURB,
    });
    // Always there, so the lines keep their height when a page comes or goes.
    el.querySelector('.fx-srows')!.after(
      h('div', { class: 'fx-vault__pages', style: { visibility: pages > 1 ? 'visible' : 'hidden' } }, turn(-1, 'Previous page', '◀'), h('span', {}, `PAGE ${sparePage + 1} / ${pages}`), turn(1, 'Next page', '▶')),
      ...(forgeOwned(state) ? [forgeBar()] : []));
    return el;
  }

  /** Charm Forge: 3 free charms of a rarity → 1 of the next rarity. */
  function forgeBar(): HTMLElement {
    return h('div', { class: 'fx-forge' },
      h('div', { class: 'fx-forge__name' }, 'CHARM FORGE', h('span', {}, `${FORGE_COST} spare into 1 better`)),
      ...RARITY_ORDER.filter((r) => forgeResult(r)).map((r) => {
        const free = forgeable(state, r);
        const have = free.length;
        const melts = free.slice(0, FORGE_COST).map((c) => charmLabel(c.target)).join(', ');
        const next = forgeResult(r)!;
        return h('button', {
          class: 'fx-forge__btn', type: 'button', disabled: have < FORGE_COST, dataset: { forge: r },
          style: { '--rc': RARITIES[r].color, '--nc': RARITIES[next].color },
          title: have < FORGE_COST ? `Need ${FORGE_COST} spare ${RARITIES[r].label} charms (you have ${have})` : `Forge ${FORGE_COST} ${RARITIES[r].label} (${melts}) into 1 ${RARITIES[next].label}, for the same hand or suit as one of them`,
        },
          h('span', {}, `${FORGE_COST} ${RARITIES[r].label}`),
          h('b', {}, `→ ${RARITIES[next].label}`),
          h('em', {}, have < FORGE_COST ? `${have}/${FORGE_COST}` : 'MELT'));
      }));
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

  /** A line of the cash-out section: a small heading, then what it says. */
  const fact = (name: string, tone: string, ...body: (Node | string | null)[]): HTMLElement =>
    h('div', { class: `fx-fact is-${tone}` }, h('small', {}, name), h('div', {}, ...body));

  function cashSection(open: boolean): HTMLElement {
    const p = pending();
    const eff = computeAngelEffects(state.angel.levels, state.angel.angelsLifetime);
    const after = computeAngelEffects(state.angel.levels, state.angel.angelsLifetime + p);
    const more = state.roundsNeeded > 1;
    const rule = ruleChips(state);
    const outs = state.angel.cashOuts ?? 0;
    const { active, next } = state.house;
    const rules = houseRulesOpen(state);
    const pick = chosenTable(state);
    const kings = kingsLearned(state);
    const facts = [
      keepTableOwned(state) ? h('div', { class: 'fx-fact is-blue fx-desk__move' }, h('small', {}, 'BRING A TABLE'),
        h('div', {},
          h('select', { class: 'fx-charm__pick', dataset: { keepTable: '1' }, aria: { label: 'Table to bring into the next run' } },
            ...state.tables.map((t) => h('option', { value: String(t.id), selected: t.id === pick.id }, tableLine(t)))),
          h('span', {}, movingTable(state) ? 'Opens your next run as Table 1.' : `Comes along if you cash out ♛ ${KEEP_TABLE_CHIPS} or more.`))) : null,
      kings.length ? h('div', { class: 'fx-fact is-blue fx-desk__move' }, h('small', {}, 'NEXT KING'),
        h('div', {},
          h('select', { class: 'fx-charm__pick', dataset: { kingNext: '1' }, aria: { label: 'King at work in the next run' } },
            ...[...kings, null].map((id) => h('option', { value: id ?? 'none', selected: id === kingNext(state) }, id ? ANGEL_UPGRADES[id]!.name : 'Nobody'))),
          h('span', {}, `${kingNow(state) ? `${ANGEL_UPGRADES[kingNow(state)!]!.name} works` : 'No King works'} this run.`))) : null,
      rules && active ? fact('HOUSE RULE', 'plum', h('span', {}, `${RULES[active].name}. Cash out to beat it: +${RULE_CHIPS} ♛, and for good: ${RULES[active].reward}.`)) : null,
      rules && next ? fact('NEXT RUN', 'plum', h('span', {}, `${RULES[next].name}. ${RULES[next].rule}`)) : null,
      // Reasons to keep this run going.
      tenTablesHint(state) ? fact('BEFORE YOU GO', 'gold', h('span', {}, tenTablesHint(state))) : null,
      outs === TWO_ROUND_CASH_OUTS - 1 ? fact('AFTER THIS', 'gold', h('span', {}, `Later runs need every hand found ${roundsNeeded(outs + 1)} times before you can cash out.`)) : null,
    ];
    return storeSection({
      slug: slugOf('cash'), title: 'Cash Out', open,
      body: h('div', { class: 'fx-desk' },
        h('div', { class: 'fx-desk__main' },
          h('div', { class: 'fx-desk__hero' },
            h('div', { class: 'fx-desk__chip', aria: { hidden: 'true' } }, '♛'),
            h('div', { class: 'fx-desk__copy' },
              h('b', { class: 'fx-desk__big' }, p > 0 ? `+${formatShort(p)} PLATINUM` : state.handsComplete ? `${formatShort(state.platinumEarned)} PLATINUM WAITING` : 'KEEP SHUFFLING'),
              h('span', {}, p > 0
                ? [
                  `Rounds +${p - state.runBonusChips - rule}`,
                  state.runBonusChips ? `${bountiesPaid(state) * BOUNTY_CHIPS === state.runBonusChips ? 'Bounties' : 'Bounties and extras'} +${state.runBonusChips}` : '',
                  rule ? `House Rule +${rule}` : '',
                ].filter(Boolean).join(' · ')
                : state.handsComplete ? `Every hand found! ${openMoreTables(state)} to cash out (${state.tables.length} of ${state.cashOutTables}).`
                : `Find every poker hand ${more ? `${state.roundsNeeded} times ` : ''}this run${andTables(state)}, and you can cash out.${state.runBonusChips ? ` ♛ ${state.runBonusChips} from bounties ${state.runBonusChips === 1 ? 'is' : 'are'} waiting.` : ''}`))),
          h('div', { class: 'fx-fact is-silver fx-desk__round' },
            h('i', { class: 'fx-desk__fill', aria: { hidden: 'true' } }),
            h('small', {}, `ROUND ${state.runRounds + 1}${more && !state.handsComplete ? ` OF ${state.roundsNeeded}` : ''}`),
            h('div', { class: 'fx-desk__next' })),
          h('div', { class: 'fx-fact is-gold fx-desk__boost', title: `Includes +${Math.round(eff.bankedBonus * 100)}% from platinum earned (+${Math.round(ANGEL_CONFIG.BONUS_PER_CHIP * 100)}% per chip, ever)` },
            h('small', {}, 'INCOME'),
            h('div', {}, `×${eff.incomeMult.toFixed(2)}`, p > 0 ? h('em', {}, ` → ×${after.incomeMult.toFixed(2)}`) : null))),
        ...facts,
        h('button', { class: 'fx-desk__btn', type: 'button', disabled: p <= 0, dataset: { cashout: '1' } },
          p > 0 ? `CASH OUT · +${formatShort(p)} ♛` : 'NOT YET')),
    });
  }

  /** What a cash-out takes and what it leaves. */
  function keepSection(open: boolean): HTMLElement {
    const tiers = handTiersAtStake(state);
    const list = (name: string, tone: 'green' | 'red', items: (string | null)[]): HTMLElement => {
      const box = tagBox(name, tone, h('ul', {}, ...items.filter((x) => x !== null).map((x) => h('li', {}, x))));
      box.classList.add(tone === 'green' ? 'is-keep' : 'is-lose');
      return box;
    };
    return storeSection({
      slug: slugOf('keep'), title: 'Keep and lose', open,
      body: h('div', { class: 'fx-desk__lists' },
        list('YOU KEEP', 'green', [
          'Platinum and talents',
          movingTable(state) ? `Table ${chosenTable(state).id}, decks and all` : null,
          'Lucky Charms, off their tables',
          'Achievements and mastered hands',
          payTablesUnlocked(state) ? 'Pay tables' : null,
          FEATURES.chips ? 'Chips' : null,
          'Your Archive',
          tiers ? `${keepPct()}% of your Hand Upgrade tiers` : null,
        ]),
        list('YOU LOSE', 'red', [
          'Cash',
          'Tables and their decks',
          'Table and shop upgrades',
          FEATURES.consumables ? 'Consumables' : null,
          'Staff, until they come back',
          "This run's Hands book",
          tiers ? `${100 - keepPct()}% of your Hand Upgrade tiers` : null,
        ]),
        h('button', { class: 'fx-desk__go', type: 'button', dataset: { cashTour: '1' } }, 'SHOW ME HOW IT WORKS')),
    });
  }

  function signs(): void {
    const on = state.pit.charms.filter((c) => c.tableId !== null).length;
    const slots = state.tables.reduce((n, t) => n + luckySlots(state, t.id), 0);
    const charms: SectionSign[] = [
      { slug: slugOf('tables'), name: 'TABLES', note: `${on}/${slots}`, ready: state.pit.boxes, label: 'Lucky Charms on tables', art: () => [talentArt('more_tables')] },
      { slug: slugOf('charms'), name: 'CHARMS', note: `${state.pit.charms.length - on} spare`, label: 'Spare charms', art: () => [charmArt('Hearts')] },
    ];
    if (!plat()) {
      store.setSigns([...charms, { slug: 'mg-secret', name: MYSTERY_NAME, label: 'Locked', art: () => [h('span', { class: 'fx-prod__icon' }, MYSTERY_ICON)] }]);
      return;
    }
    const p = pending();
    store.setSigns([
      { slug: slugOf('cash'), name: 'CASH OUT', note: p > 0 ? `+${formatShort(p)} ♛` : `${Math.floor(bookShare() * 100)}%`, art: () => [officeArt('chips')] },
      ...charms,
      { slug: slugOf('talents'), name: 'TALENT LEDGER', note: talentLevels(state), ready: talentsReady(purchases), art: () => [officeArt('book')] },
      { slug: slugOf('keep'), name: 'KEEP & LOSE', label: 'What a cash-out keeps and takes', art: () => [officeArt('keep')] },
    ]);
  }

  const view = liveRender({
    state, root, host,
    key: () => JSON.stringify([
      plat() ? [pending(), state.platinumEarned, state.runBonusChips, state.runRounds, talentLedgerKey(state), state.cashOutTables, keepTableOwned(state) ? [state.keepTableId, chosenTable(state).id, state.tables.map(isFull)] : 0] : 0,
      state.pit.charms.map((c) => [c.id, c.tableId]), state.tables.map((t) => [t.doubler, t.doublerLevel, t.charms]), state.pit.boxes, state.tables.length, state.staffMet.casino, state.pit.slotsBought, state.tables.map((t) => t.luckySlots),
      state.angel.cashOuts ?? 0, state.house, forgeOwned(state), sparePage, spareRoom,
    ]),
    render: () => {
      signs();
      const open = (p: OfficePage): boolean => store.open() === slugOf(p);
      requestAnimationFrame(fitSpares);
      if (!plat()) {
        return [tablesSection(open('tables')), charmsSection(open('charms')),
          storeSection({ slug: 'mg-secret', title: MYSTERY_NAME, open: store.open() === 'mg-secret', body: lockedOffice() })];
      }
      const ledger = TalentLedger({ state, purchases });
      return [cashSection(open('cash')), tablesSection(open('tables')), charmsSection(open('charms')),
        storeSection({ slug: slugOf('talents'), title: 'Talent Ledger', open: open('talents'), body: ledger }),
        keepSection(open('keep'))];
    },
    live: () => {
      signs();
      if (plat()) liveOffice();
    },
  });

  function liveOffice(): void {
    const next = state.nextRoundChips;
    const share = next ? bookShare() : 1;
    const fill = host.querySelector<HTMLElement>('.fx-desk__fill');
    const w = `${Math.floor(share * 100)}%`;
    if (fill && fill.style.width !== w) fill.style.width = w;
    const txt = host.querySelector<HTMLElement>('.fx-desk__next');
    const t = next
      ? `${(Math.floor(share * 1000) / 10).toFixed(1)}% of hands for +${next}\u00a0♛`
      : 'Your first run pays 1 ♛. Later ones pay 1 a round.';
    if (txt && txt.textContent !== t) txt.textContent = t;
  }

  host.addEventListener('change', (e) => {
    const keep = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-keep-table]');
    if (keep) { state.keepTableId = Number(keep.value); state.markChanged(); return; }
    const king = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-king-next]');
    if (king) { pickKing(state, king.value as KingId | 'none'); king.blur(); return; }
    const sel = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-assign]');
    const add = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-add-to]');
    const picked = sel ?? add;
    if (!picked?.value) return;
    if (sel) assignCharm(state, Number(sel.dataset.assign), Number(sel.value));
    else assignCharm(state, Number(picked.value), Number(picked.dataset.addTo));
    // Redraws wait while a list has focus: let go so the charm shows at once.
    picked.blur();
  });
  host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const un = t.closest<HTMLElement>('[data-unassign]');
    if (un) { assignCharm(state, Number(un.dataset.unassign), null); return; }
    if (t.closest('[data-auto]')) { autoPlaceCharms(state); return; }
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
    const sp = t.closest<HTMLButtonElement>('[data-spares]');
    if (sp && !sp.disabled) { sparePage += Number(sp.dataset.spares); view.refresh(); return; }
    const pick = t.closest<HTMLElement>('[data-talent]');
    if (pick) {
      const id = pick.dataset.talent!;
      selectTalent(id, true);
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
      const way = purchases.talentWay(id)?.path ?? [id];
      if (purchases.buyAngelUpgrade(id) || purchases.learnWay(id)) {
        for (const x of way) host.querySelector(`[data-talent="${x}"]`)?.classList.add('is-flash');
        // LEARN is drawn twice (page and phone slip): focus the one showing.
        [...host.querySelectorAll<HTMLElement>('[data-learn]:not(:disabled)')].find((b) => b.offsetParent)?.focus({ preventScroll: true });
      }
      return;
    }
    const king = t.closest<HTMLButtonElement>('[data-king]');
    if (king) { pickKing(state, king.dataset.king as KingId | 'none'); view.refresh(); return; }
    const rs = t.closest<HTMLButtonElement>('[data-talent-reset]');
    if (rs && !rs.disabled) {
      const c = purchases.canResetTalents();
      const again = talentsWorth(state.angel.levels);
      if (!c.ok) return;
      void ask({
        title: 'RESET TALENTS', icon: '♛', yes: `RESET · ${TALENT_RESET_FEE} ♛`, no: 'KEEP THEM', danger: true,
        body: [
          `Every talent is unlearned and you get back the ${c.refund} platinum you paid for them. After the ${TALENT_RESET_FEE} platinum fee you'll have ${c.after} to spend.`,
          again > c.refund ? tagBox('COSTS MORE NOW', 'red', h('p', {}, `You got some of them cheaper: learning them all again costs ${again}.`)) : null,
          tagBox('YOU KEEP', 'green', h('p', {}, `Your bonus for platinum earned${state.tables.length > TABLE_CAP_BASE ? `, and your ${state.tables.length} tables for this run. Learn ${ANGEL_UPGRADES.more_tables!.name} again to have room for them in the next one` : ''}.`)),
        ],
      }).then((yes) => {
        if (!yes || !purchases.resetTalents()) return;
        selectTalent('more_tables');
        view.refresh();
        saveSystem.save();
      });
      return;
    }
    const co = t.closest<HTMLButtonElement>('[data-cashout]');
    if (co && !co.disabled) {
      const p = pending();
      if (p <= 0) return;
      const before = [
        state.offers.invest ? `The Investor still has ${formatMoney(state.offers.invest.stake)} of yours. Cash out now and you won't get it back.` : null,
        tenTablesHint(state),
      ].filter((x) => x !== null);
      void ask({
        title: 'CASH OUT?', icon: '♛', yes: `CASH OUT · +${formatShort(p)}`,
        body: [
          `You get ${formatShort(p)} platinum chip${p === 1 ? '' : 's'} and a new run begins.`,
          before.length ? tagBox('BEFORE YOU GO', 'gold', ...before.map((x) => h('p', {}, x))) : null,
          tagBox('RESETS', 'red', h('p', {}, `Cash, tables, decks, shop upgrades and the Hands book.${handTiersAtStake(state) ? ` Hand Upgrades drop to ${keepPct()}% of their tiers.` : ''}`)),
          tagBox('YOU KEEP', 'green', h('p', {}, `${movingTable(state) ? `Table ${chosenTable(state).id}, platinum` : 'Platinum'}, talents, achievements and lifetime stats.`)),
          state.house.next ? tagBox('NEXT RUN', 'plum', h('p', {}, `Played under a House Rule: ${RULES[state.house.next].name}.`)) : null,
        ],
      }).then((yes) => {
        if (!yes || pending() <= 0) return;
        purchases.cashOut();
        saveSystem.save();
        // Straight to the ledger: there are chips to spend.
        openOfficePage('talents');
      });
    }
  });

  const offCompact = compactCards(root, { card: '.fx-ltable', key: 'table' });
  const onPage = (): void => {
    if (!wanted) return;
    store.show(slugOf(wanted));
    wanted = null;
  };
  document.addEventListener(PAGE_EVENT, onPage);
  const ro = new ResizeObserver(() => requestAnimationFrame(fitSpares));
  ro.observe(root);
  (root as { __cleanup?: () => void }).__cleanup = () => { view.off(); offCompact(); store.off(); ro.disconnect(); document.removeEventListener(PAGE_EVENT, onPage); };
  return root;
}
