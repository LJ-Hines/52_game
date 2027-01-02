/**
 * TalentLedger — an open ledger: the platinum talents.
 *
 * Left page: the map (TalentMap.ts), 52 talents laid out as a deck of cards with
 * small steps between them. Right page: the entry for the talent you picked, where
 * you LEARN it with platinum chips, along with everything on the cheapest way to it.
 * Talents are kept through every cash-out; RESET TALENTS, under the account,
 * unlearns them all and pays back what they cost.
 *
 * ManagePanel rebuilds it when `talentLedgerKey()` changes.
 */
import type { GameState } from '../game/state';
import type { Purchases } from '../game/purchase';
import {
  ANGEL_UPGRADES, ROOT_OPENS, TALENT_RESET_FEE, angelUpgradeCost, computeAngelEffects, perkLevel, talentOpen,
  type AngelUpgradeDef,
} from '../game/angelPrestige';
import { introSeen } from '../game/intros';
import { isKing, kingNext, kingNow, talentStatus } from '../game/talentFx';
import { TALENT_SPOTS } from '../game/talentMap';
import { formatShort } from '../utils/format';
import { h } from '../utils/dom';
import { talentArt } from './art/talentArt';
import { GLYPH, shortName, talentMapView } from './TalentMap';

const DEFS = Object.values(ANGEL_UPGRADES);
const ROOT = 'more_tables';

const pctText = (x: number): string => `${Math.round(x * 1000) / 10}%`;

/** What the talent gives now, and what the next level would give. */
function effectLines(state: GameState, def: AngelUpgradeDef, lvl: number): { now: string | null; next: string | null } {
  let at: (l: number) => string;
  if (def.step) return { now: null, next: null }; // (its entry has said it)
  if (def.describe) at = def.describe;
  else if (def.incomeMultPerLevel) at = (l) => `+${pctText(def.incomeMultPerLevel! * l)} cash`;
  else if (def.autoIntervalCutPerLevel) at = (l) => `−${pctText(1 - Math.pow(1 - def.autoIntervalCutPerLevel!, l))} auto-shuffle wait`;
  else if (def.comboCapBonusPerLevel) {
    const cap = computeAngelEffects(state.angel.levels, state.angel.angelsLifetime).comboCap;
    at = (l) => `Shuffle-chain cap ×${(cap + def.comboCapBonusPerLevel! * (l - lvl)).toFixed(0)}`;
  } else return { now: talentStatus(state, def.id), next: null };
  return { now: lvl > 0 ? at(lvl) : null, next: lvl < def.maxLevel ? at(lvl + 1) : null };
}

/** The talent on the right page (kept while you switch tabs). The first look
 *  opens on one you can afford. */
let selected: string | null = null;
/** The map goes to this one when it's next drawn. */
let goTo: string | null = null;

/** Small screens: the entry slip is open, showing the full description. */
let expanded = false;
export function toggleTalentEntry(): void { expanded = !expanded; }

/** Pick a talent. `stay`: it was tapped on the map, so leave the map where it is. */
export function selectTalent(id: string, stay = false): void {
  if (!ANGEL_UPGRADES[id]) return;
  selected = id;
  if (!stay) goTo = id;
}

/** Everything in the ledger that can change, for ManagePanel's rebuild check. */
export function talentLedgerKey(state: GameState): unknown {
  return [selected, goTo, expanded, state.angel.angelsBanked, state.angel.levels, state.kings, state.bonusRun ? 1 : 0, state.staffMet, introSeen(state, 'talent_reset'),
    selected && talentStatus(state, selected)];
}

const learned = (state: GameState): { got: number; all: number } => ({
  got: DEFS.reduce((n, d) => n + Math.min(d.maxLevel, perkLevel(state.angel.levels, d.id)), 0),
  all: DEFS.reduce((n, d) => n + d.maxLevel, 0),
});
/** "15/163", for the ledger's sign. */
export function talentLevels(state: GameState): string {
  const { got, all } = learned(state);
  return `${got}/${all}`;
}

/** What the next level of More Tables opens the way to. */
function opensNext(levels: Record<string, number>, def: AngelUpgradeDef): string | null {
  if (def.id !== ROOT) return null;
  const waiting = Object.entries(ROOT_OPENS).filter(([id]) => !talentOpen(levels, ANGEL_UPGRADES[id]!));
  if (!waiting.length) return null;
  const at = Math.min(...waiting.map(([, l]) => l));
  return `Level ${at}: ${waiting.filter(([, l]) => l === at).map(([id]) => `${GLYPH[TALENT_SPOTS[id]!.suit!]} ${shortName(ANGEL_UPGRADES[id]!)}`).join(', ')}`;
}

const chipIcon = (): HTMLElement => h('span', { class: 'fx-tl__chip', aria: { hidden: 'true' } }, '♛');

/** A talent's picture in its ring. */
function ring(d: AngelUpgradeDef, lvl: number): HTMLElement {
  const suit = TALENT_SPOTS[d.id]!.suit;
  return h('span', { class: 'fx-tl__ring', style: { '--max': d.maxLevel, '--lvl': Math.min(lvl, d.maxLevel) } },
    h('span', { class: 'fx-tl__face' }, talentArt(d.id) ?? h('i', {}, suit ? GLYPH[suit] : '$')));
}

const chips = (n: number): string => `${n} CHIP${n === 1 ? '' : 'S'}`;

/** Who works this run and the next, and the button that changes it. */
function kingLine(state: GameState, def: AngelUpgradeDef): HTMLElement | null {
  if (!isKing(def.id) || !perkLevel(state.angel.levels, def.id)) return null;
  const now = kingNow(state) === def.id, next = kingNext(state) === def.id;
  const says = now ? next ? 'At work, this run and the next' : 'At work until you cash out'
    : next ? 'Starts when you cash out' : 'Resting. Only one King works at a time';
  return h('div', { class: 'fx-tl__king' }, h('span', {}, says),
    h('button', { type: 'button', dataset: { king: next ? 'none' : def.id } }, next ? 'REST NEXT RUN' : 'WORK NEXT RUN'));
}

export function TalentLedger({ state, purchases }: { state: GameState; purchases: Purchases }): HTMLElement {
  const levels = state.angel.levels;
  if (!selected) selectTalent(DEFS.find((d) => !d.step && purchases.canBuyAngelUpgrade(d.id).ok)?.id ?? ROOT);

  // ── Right page: the picked talent's entry ────────────────────────────
  const def = ANGEL_UPGRADES[selected!]!;
  const suit = TALENT_SPOTS[def.id]!.suit;
  const lvl = perkLevel(levels, def.id);
  const buy = purchases.canBuyAngelUpgrade(def.id);
  const full = lvl >= def.maxLevel;
  // Further off: the cheapest way there, learned in one go.
  const way = !full && buy.locked ? purchases.talentWay(def.id) : null;
  const ok = way ? way.ok : buy.ok;
  const st = full ? 'full' : buy.locked && !way ? 'locked' : ok ? 'ready' : 'open';
  const cost = way ? way.cost : angelUpgradeCost(def, lvl);
  const fx = effectLines(state, def, lvl);
  const opens = opensNext(levels, def);
  const price = chips(cost);
  const steps = way ? way.path.length : 1;
  const all = steps > 1 ? ` ALL ${steps}` : '';
  const learn = buy.wait ? buy.reason!.toUpperCase() : `${ok ? `LEARN${all} ·` : 'NEED'} ${price}`;
  const kind = def.step ? 'A small step' : def.king ? 'King, a rule changer' : full ? 'Learned' : `Level ${lvl} of ${def.maxLevel}`;
  const far = way && steps > 1 ? `${steps} steps by the cheapest way` : null;
  // Small screens: a one-line summary (name, what it gives, LEARN) with an
  // arrow that opens the rest. Hidden on wide screens, where it all shows.
  const bar = h('div', { class: 'fx-tl__bar' },
    h('button', {
      class: 'fx-tl__more', type: 'button', dataset: { talentMore: '1' },
      aria: { expanded: String(expanded), label: `${def.name}: ${expanded ? 'hide' : 'show'} details` },
    },
      ring(def, lvl),
      h('span', {},
        h('b', {}, shortName(def), def.maxLevel > 1 ? h('small', {}, `${lvl}/${def.maxLevel}`) : null, h('i', { aria: { hidden: 'true' } }, expanded ? '▼' : '▲')),
        h('em', {}, st === 'locked' ? `🔒 ${buy.reason ?? 'Locked'}` : fx.next ?? fx.now ?? def.desc))),
    full ? h('div', { class: 'fx-tl__done' }, '✓ LEARNED')
      : st === 'locked' ? null
        : h('button', { class: 'fx-tl__learn', type: 'button', disabled: !ok, dataset: { learn: def.id } },
          ...(buy.wait ? def.cashOuts?.[lvl] ? ['AFTER', `CASH-OUT ${def.cashOuts[lvl]}`] : ['NOT NOW'] : [ok ? `LEARN${steps > 1 ? ` ${steps}` : ''}` : 'NEED', price]).map((x) => h('span', {}, x))),
  );
  const rows = ([['Now', fx.now, 'now'], [lvl > 0 ? 'Next' : 'Gives', fx.next, 'next'], ['Opens', opens, 'opens'], ['Catch', def.catch, 'catch'], ['Way', far, 'opens']] as const).filter(([, v]) => v);
  const entry = h('div', { class: `fx-tl__entry is-${st}${expanded ? ' is-expanded' : ''}`, aria: { live: 'polite' } },
    bar,
    h('div', { class: 'fx-tl__head' },
      ring(def, lvl),
      h('div', {}, h('h4', {}, def.name), h('span', {}, suit && !def.step ? `${TALENT_SPOTS[def.id]!.rank}${GLYPH[suit]} · ${kind}` : kind))),
    h('p', {}, def.desc),
    rows.length ? h('dl', { class: 'fx-tl__fx' }, ...rows.map(([k, v, c]) => h('div', { class: `is-${c}` }, h('dt', {}, k), h('dd', {}, v!)))) : null,
    kingLine(state, def),
    full ? (def.king ? null : h('div', { class: 'fx-tl__stamp' }, 'PAID IN FULL'))
      : st === 'locked' ? h('div', { class: 'fx-tl__say' }, `🔒 ${buy.reason ?? 'Locked'}`)
        : h('button', { class: 'fx-tl__learn', type: 'button', disabled: !ok, dataset: { learn: def.id } },
          learn),
  );

  const map = talentMapView(state, purchases);
  map.paint(def.id, way);
  if (goTo) { map.show(goTo); goTo = null; }

  const reset = purchases.canResetTalents();
  const { got, all: total } = learned(state);
  return h('div', { class: 'fx-tl' },
    // On the desk around the book.
    h('div', { class: 'fx-tl__lamp', aria: { hidden: 'true' } }),
    h('div', { class: 'fx-tl__pen', aria: { hidden: 'true' } }),
    h('div', { class: 'fx-tl__chips', aria: { hidden: 'true' } }, h('i', {}), h('i', {}), h('i', {})),
    h('div', { class: 'fx-tl__book' },
      h('div', { class: 'fx-tl__page is-left' },
        map.el),
      h('div', { class: 'fx-tl__page is-right' },
        h('div', { class: 'fx-tl__account' },
          h('h3', { class: 'fx-tl__title' }, 'PLATINUM ACCOUNT'),
          h('div', { class: 'fx-tl__funds' }, chipIcon(), h('b', {}, formatShort(state.angel.angelsBanked)), h('span', {}, 'to spend')),
          h('div', { class: 'fx-tl__got' },
            h('span', {}, 'Levels learned'), h('b', {}, `${got}/${total}`),
            h('i', { aria: { hidden: 'true' } }, h('u', { style: { width: `${(got / total) * 100}%` } }))),
          reset.ok || introSeen(state, 'talent_reset')
            ? h('button', {
              class: 'fx-tl__reset', type: 'button', disabled: !reset.ok, dataset: { talentReset: '1' },
              title: reset.reason ?? `Unlearn every talent and get back the ${reset.refund} platinum you paid`,
            }, 'RESET', h('span', {}, ' TALENTS'), ` · ${TALENT_RESET_FEE} ♛`)
            : null),
        entry),
    ),
  );
}

/** Talents you can afford right now (for badges). Not the small steps: one of those is nearly always open. */
export function talentsReady(purchases: Purchases): number {
  return DEFS.filter((d) => !d.step && purchases.canBuyAngelUpgrade(d.id).ok).length;
}

