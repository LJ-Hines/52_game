/**
 * Archive panel — "The Vault": memorable shuffles, laid out like the Shop
 * (storefront.ts) with a sign for each list.
 *
 * RECENT / TOP SCORES / MOMENTS list the hands switched on at the top
 * (Royal and Straight Flushes until the player adds more). STARRED shows
 * every ☆, and BEST LINE lays out the highest-scoring single line ever.
 *
 * One line per shuffle: the winning cards, hand, what it paid, a ☆ (keeps
 * the entry safe from eviction). Pressing the line, or VIEW, opens the
 * 52-card window (DeckView.ts). As many lines as fit make a page.
 */

import { GameState } from '../../game/state';
import {
  type ShuffleRecord,
  ARCHIVE_HANDS,
  decodeDeck,
  shownHands,
  toggleBookmark,
  toggleShownHand,
} from '../../game/uniqueShuffle';
import { h } from '../../utils/dom';
import { liveRender } from '../paneKit';
import { Storefront, storeSection, sumBox, setSum } from '../storefront';
import { tagBox } from '../tagBox';
import { handArt, vaultArt, windowArt } from '../art/cardArt';
import { handColor } from '../handColors';
import { dealtAt, deckLayout, openShuffleModal } from '../DeckView';
import { formatMoney } from '../../utils/format';
import { Card } from '../../core/Card';
import { HandDetector } from '../../core/HandDetector';
import type { HandType } from '../../core/types';

const LISTS = ['recent', 'all', 'best', 'bookmarked', 'moments'] as const;
type ArchiveFilter = typeof LISTS[number];
const TITLE: Record<ArchiveFilter, string> = {
  recent: 'Most Recent', all: 'Highest Scores', best: 'Best Line Ever', bookmarked: 'Starred', moments: 'Moments',
};
const slugOf = (f: ArchiveFilter): string => `vault-${f}`;

interface Deps {
  state: GameState;
}

const HAND_EMBLEM: Record<string, string> = {
  'Royal Flush': '♛',
  'Straight Flush': '★',
  'Four of a Kind': '4',
  'Full House': '⌂',
  'Flush': '◆',
  'Straight': '⇒',
  'Three of a Kind': '3',
  'Two Pair': '2P',
  'One Pair': 'P',
  'High Card': '·',
};

/** The cards that made each record's best hand, found once per shuffle. */
const winners = new Map<string, Card[]>();
function winningCards(rec: ShuffleRecord): Card[] {
  let out = winners.get(rec.hash);
  if (!out) {
    if (winners.size >= 500) winners.clear();
    const cards = decodeDeck(rec.encoded).map((c) => new Card(c.suit, c.rank));
    const hand = new HandDetector().detect(cards).hands
      .filter((x) => x.type === rec.bestHand)
      .sort((a, b) => b.score - a.score)[0];
    out = hand ? cards.slice(hand.start, hand.start + hand.cardCount) : [];
    winners.set(rec.hash, out);
  }
  return out;
}

export function ArchivePanel({ state }: Deps): HTMLElement {
  const store = Storefront({
    id: 'archive', cls: 'fx-pane archive-view', title: 'THE VAULT', label: 'Archive lists',
    onOpen: () => relist(),
  });
  const { root, counter: host } = store;
  const filter = (): ArchiveFilter => LISTS.find((f) => slugOf(f) === store.open()) ?? 'recent';

  /** One switch per hand; any mix can be on. */
  const switches = ARCHIVE_HANDS.map((type) => ({
    type,
    el: h('button', {
      class: 'fx-vault__hand', type: 'button', style: { '--acc': handColor(type) },
      aria: { label: type },
      onClick: () => { toggleShownHand(state.shuffleArchive, type); relist(); state.markChanged(); },
    }, h('span', {}, type.toUpperCase()), h('abbr', { aria: { hidden: 'true' } }, shortHand(type))),
  }));
  const handBar = h('div', { class: 'fx-vault__hands', role: 'group', aria: { label: 'Hands to show' } },
    ...switches.map((x) => x.el));

  /** Back to the first page of a fresh list. */
  function relist(): void { page = 0; list = null; view.refresh(true); fitRows(); }

  function recordsFor(f: ArchiveFilter): ShuffleRecord[] {
    const all = state.shuffleArchive.records;
    if (f === 'bookmarked') return all.filter((r) => r.bookmarked);
    const on = shownHands(state.shuffleArchive);
    const recs = all.filter((r) => on.includes(r.bestHand));
    switch (f) {
      case 'moments':    return recs.filter((r) => r.momentId);
      case 'all':        return recs.sort((a, b) => b.score - a.score);
      case 'recent':
      default:           return recs;
    }
  }

  function recordRow(rec: ShuffleRecord): HTMLElement {
    const moment = rec.momentId?.replace(/_/g, ' ').toUpperCase();
    return h('article', {
      class: 'fx-vrow' + (rec.bookmarked ? ' is-pinned' : ''),
      dataset: { hash: rec.hash },
      style: { '--acc': handColor(rec.bestHand) },
    },
      h('div', { class: 'fx-prod__window' }, ...vaultArt(rec.hash, rec.bestHand, winningCards(rec), HAND_EMBLEM[rec.bestHand] ?? '·')),
      h('h3', {}, rec.bestHand),
      h('span', { class: 'fx-vrow__when' }, `Deck ${rec.lineId + 1} · ${dealtAt(rec)}`),
      moment ? h('em', { title: moment }, `✦ ${moment}`) : null,
      h('b', {}, `+${formatMoney(rec.score)}`),
      h('button', { class: 'fx-vrow__view', type: 'button', aria: { label: `View all 52 cards of this ${rec.bestHand}` } }, 'VIEW'),
      h('button', {
        class: 'fx-prod__pin' + (rec.bookmarked ? ' is-on' : ''), type: 'button',
        dataset: { mark: rec.hash },
        title: rec.bookmarked ? 'Starred: press to remove' : 'Star this shuffle to keep it safe',
        aria: { label: rec.bookmarked ? 'Remove star' : 'Star this shuffle', pressed: String(!!rec.bookmarked) },
      }, rec.bookmarked ? '★' : '☆'),
    );
  }

  /** The highest-scoring line ever, laid out in full. */
  function bestLine(): HTMLElement {
    const a = state.shuffleArchive;
    const rec = a.bestLine;
    if (!rec) {
      return h('div', { class: 'fx-shop__empty' },
        h('b', {}, 'NO BEST LINE YET'),
        h('span', {}, 'Your highest-scoring line from a single shuffle will be laid out here.'));
    }
    const { deck, hands } = deckLayout(rec);
    return tagBox('ONE LINE, ONE SHUFFLE', 'gold', h('div', { class: 'fx-bestline' },
        h('b', { class: 'fx-bestline__score' }, `+${formatMoney(rec.score)}`),
        h('p', { class: 'fx-bestline__what' }, h('span', {}, 'Best hand: '), `${rec.bestHand} · Deck ${rec.lineId + 1} · ${dealtAt(rec)}`),
        // Older saves kept the record score but not always its cards.
        rec.score < a.bestScore
          ? h('p', { class: 'fx-bestline__note' }, `Your record is +${formatMoney(a.bestScore)}, but its cards weren't saved back then. This is the best line still on file.`)
          : null,
        deck, hands));
  }

  function empty(f: ArchiveFilter): HTMLElement {
    const on = shownHands(state.shuffleArchive);
    const starred = f === 'bookmarked';
    return h('div', { class: 'fx-shop__empty' },
      h('b', {}, starred ? 'NOTHING STARRED YET' : !on.length ? 'NO HANDS SWITCHED ON' : f === 'moments' ? 'NO MOMENTS YET' : 'NOTHING HERE YET'),
      h('span', {}, starred
        ? 'Press ☆ on any shuffle to keep it here for good.'
        : !on.length ? 'Switch on a hand above to see its shuffles.'
        : on.length < ARCHIVE_HANDS.length ? 'Rare hands are saved here automatically. Switch on more hands above to see the rest.'
        : 'Shuffle the tables. Rare hands and high scores are saved here automatically.'));
  }

  /** Lines to a page: as many as the room takes (fitRows). */
  let per = 7;
  let page = 0;
  /** The list being paged through. Held still past page 1, so a new find
   *  doesn't push every line along while you read. */
  let list: ShuffleRecord[] | null = null;

  function rowsFor(f: ArchiveFilter): HTMLElement {
    if (!list || page === 0) list = [...recordsFor(f)];
    else if (f === 'bookmarked') list = list.filter((r) => r.bookmarked);
    if (!list.length) return empty(f);
    const pages = Math.ceil(list.length / per);
    page = Math.min(page, pages - 1);
    const turn = (by: number, label: string, glyph: string): HTMLElement => h('button', {
      class: 'fx-vault__turn', type: 'button', dataset: { turn: String(by) }, aria: { label }, disabled: page + by < 0 || page + by >= pages,
    }, glyph);
    return h('div', { class: 'fx-vault__list' },
      h('div', { class: 'fx-store__rows' }, ...list.slice(page * per, (page + 1) * per).map(recordRow)),
      h('div', { class: 'fx-vault__pages' },
        turn(-1, 'Previous page', '◀'), h('span', {}, `PAGE ${page + 1} / ${pages}`), turn(1, 'Next page', '▶')));
  }

  /** Measure how many lines fit: with one line showing, the list is as tall
   *  as the room left for it. */
  function fitRows(): void {
    const rows = host.querySelector<HTMLElement>('.fx-shelf:not([hidden]) .fx-store__rows');
    if (!rows || !root.isConnected) return;
    rows.classList.add('is-measuring');
    const style = getComputedStyle(rows);
    const gap = parseFloat(style.rowGap) || 0;
    const line = parseFloat(style.getPropertyValue('--line-h')) || 50;
    // Tablets scroll the page instead of stretching the tab, so there is nothing to measure.
    const least = window.matchMedia('(min-width: 601px) and (max-width: 1100px)').matches ? 10 : 5;
    const n = Math.max(least, Math.floor((rows.clientHeight + gap) / (line + gap)));
    rows.classList.remove('is-measuring');
    if (n === per) return;
    // Keep the line at the top of the page on show.
    page = Math.floor((page * per) / n);
    per = n;
    view.refresh(true);
  }

  // Auto-shuffle can add records many times a second; new ones show at
  // most every 4s.
  let headShown: string | undefined;
  let headAt = 0;
  const view = liveRender({
    state, root, host,
    key: () => {
      const a = state.shuffleArchive;
      if (filter() === 'best') return JSON.stringify(['best', a.bestLine?.hash]);
      const head = a.records[0]?.hash;
      const now = performance.now();
      if (head !== headShown && (headShown === undefined || now - headAt >= 4000)) { headShown = head; headAt = now; }
      return JSON.stringify([filter(), page, page === 0 && headShown, shownHands(a), a.records.filter((r) => r.bookmarked).map((r) => r.hash)]);
    },
    render: () => {
      signs();
      const open = filter();
      const on = shownHands(state.shuffleArchive);
      for (const x of switches) {
        const lit = on.includes(x.type);
        x.el.classList.toggle('is-on', lit);
        x.el.setAttribute('aria-pressed', String(lit));
      }
      // Every list has its place, so tours can find it; only the open one is filled.
      return LISTS.map((f) => storeSection({
        slug: slugOf(f), title: TITLE[f], open: f === open,
        ...(f === open && f !== 'best' ? { head: [f === 'bookmarked' ? sumBox('starred', 'STARRED') : handBar, sumBox('kept', 'IN THE VAULT', 'is-extra')] } : {}),
        body: f !== open ? h('div', {}) : f === 'best' ? bestLine() : rowsFor(f),
      }));
    },
    live: () => {
      const a = state.shuffleArchive;
      signs();
      setSum(host, 'kept', `${a.records.length} shuffles`);
      setSum(host, 'starred', String(a.records.filter((r) => r.bookmarked).length));
    },
  });

  function signs(): void {
    const a = state.shuffleArchive;
    const on = shownHands(a);
    const starred = a.records.filter((r) => r.bookmarked).length;
    const moments = a.records.filter((r) => r.momentId && on.includes(r.bestHand)).length;
    store.setSigns([
      { slug: slugOf('recent'), name: 'RECENT', art: () => [handArt('Straight Flush')] },
      { slug: slugOf('all'), name: 'TOP SCORES', label: 'Highest scores', art: () => windowArt('money_bags', '$') },
      { slug: slugOf('best'), name: 'BEST LINE', art: () => [handArt('Royal Flush')] },
      { slug: slugOf('bookmarked'), name: 'STARRED', note: String(starred), art: () => windowArt('', '★') },
      { slug: slugOf('moments'), name: 'MOMENTS', note: String(moments), art: () => windowArt('challenge_champion', '✦') },
    ]);
  }

  host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const turn = t.closest<HTMLButtonElement>('[data-turn]');
    if (turn) { page += Number(turn.dataset.turn); view.refresh(true); return; }
    const mark = t.closest<HTMLElement>('[data-mark]');
    if (mark) {
      toggleBookmark(state.shuffleArchive, mark.dataset.mark!);
      state.markChanged();
      return;
    }
    const v = t.closest<HTMLElement>('.fx-vrow');
    if (v) {
      const rec = state.shuffleArchive.records.find((r) => r.hash === v.dataset.hash);
      if (rec) {
        const emblem = HAND_EMBLEM[rec.bestHand] ?? '·';
        openShuffleModal(rec, emblem, vaultArt(rec.hash, rec.bestHand, winningCards(rec), emblem)[0] ?? null);
      }
    }
  });

  // (After storefront.ts has set --room.)
  const ro = new ResizeObserver(() => requestAnimationFrame(fitRows));
  ro.observe(document.documentElement);
  ro.observe(root);
  (root as { __cleanup?: () => void }).__cleanup = () => { view.off(); store.off(); ro.disconnect(); };
  return root;
}

function shortHand(t: HandType): string {
  switch (t) {
    case 'Royal Flush': return 'RF';
    case 'Straight Flush': return 'SF';
    case 'Four of a Kind': return '4K';
    case 'Full House': return 'FH';
    case 'Flush': return 'FL';
    case 'Straight': return 'ST';
    case 'Three of a Kind': return '3K';
    case 'Two Pair': return '2P';
    case 'One Pair': return 'P';
    default: return '';
  }
}
