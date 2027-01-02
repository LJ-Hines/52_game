/**
 * Archive panel — "The Vault": gallery of memorable shuffles.
 *
 * RECENT / BY SCORE / MOMENTS list the hands switched on in the second row
 * (Royal and Straight Flushes until the player adds more). BOOKMARKED shows
 * every ☆, and BEST LINE lays out the highest-scoring single line ever.
 *
 * Each card shows: best hand, score tag, deck, time, a ☆ bookmark (keeps
 * the entry safe from eviction) and VIEW, which opens the 52-card window (DeckView.ts).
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
import { PaneFront, shelf, segmented, liveRender, compactCards, cardInfo } from '../paneKit';
import { tagBox } from '../tagBox';
import { vaultArt } from '../art/cardArt';
import { phonePager } from '../phonePager';
import { handColor } from '../handColors';
import { dealtAt, deckLayout, openShuffleModal } from '../DeckView';
import { formatMoney, formatShort } from '../../utils/format';
import { Card } from '../../core/Card';
import { HandDetector } from '../../core/HandDetector';
import type { HandType } from '../../core/types';

type ArchiveFilter = 'all' | 'best' | 'bookmarked' | 'moments' | 'recent';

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
  let filter: ArchiveFilter = 'recent';

  const filters = segmented<ArchiveFilter>('Show', [
    { id: 'recent', label: 'RECENT' },
    { id: 'all', label: 'BY SCORE' },
    { id: 'best', label: 'BEST LINE' },
    { id: 'bookmarked', label: 'BOOKMARKED' },
    { id: 'moments', label: 'MOMENTS' },
  ], (f) => { filter = f; relist(); });

  /** One switch per hand; any mix can be on. */
  const switches = ARCHIVE_HANDS.map((type) => ({
    type,
    el: h('button', {
      class: 'fx-front__filter fx-vault__hand', type: 'button', style: { '--acc': handColor(type) },
      aria: { label: type },
      onClick: () => { toggleShownHand(state.shuffleArchive, type); relist(); state.markChanged(); },
    }, h('span', {}, type.toUpperCase()), h('abbr', { aria: { hidden: 'true' } }, shortHand(type))),
  }));
  const handBar = h('div', { class: 'fx-front__filters fx-vault__hands', role: 'group', aria: { label: 'Hands to show' } },
    ...switches.map((x) => x.el));

  function relist(): void { limit = PAGE; view.refresh(true); pager.reset(); }

  const front = PaneFront({
    theme: 'vault',
    title: 'THE VAULT',
    sub: 'The rarest shuffles the universe has dealt you. Switch on more hands to see your high-scoring ones too. Press ☆ to bookmark one and keep it safe; VIEW lays out all 52 cards.',
    purses: [
      { label: 'UNIQUE SHUFFLES', icon: '◆', tone: 'blue' },
      { label: 'BEST SCORE', icon: '$', tone: 'gold' },
      { label: 'IN THE VAULT', icon: '▤', tone: 'silver' },
    ],
    tools: [filters.el, handBar],
  });
  const host = h('div', { class: 'fx-pane__host' });
  const root = h('div', { class: 'view fx-pane archive-view' }, front.el, host);

  function recordsForFilter(): ShuffleRecord[] {
    const all = state.shuffleArchive.records;
    if (filter === 'bookmarked') return all.filter((r) => r.bookmarked);
    const on = shownHands(state.shuffleArchive);
    const recs = all.filter((r) => on.includes(r.bestHand));
    switch (filter) {
      case 'moments':    return recs.filter((r) => r.momentId);
      case 'all':        return recs.sort((a, b) => b.score - a.score);
      case 'recent':
      default:           return recs;
    }
  }

  function recordCard(rec: ShuffleRecord): HTMLElement {
    return h('article', {
      class: 'fx-prod fx-prod--wide' + (rec.bookmarked ? ' is-pinned' : ''),
      dataset: { hash: rec.hash },
      style: { '--acc': handColor(rec.bestHand) },
    },
      h('div', { class: 'fx-prod__window' },
        h('button', {
          class: 'fx-prod__pin' + (rec.bookmarked ? ' is-on' : ''), type: 'button',
          dataset: { mark: rec.hash },
          title: rec.bookmarked ? 'Bookmarked — click to remove' : 'Bookmark this shuffle',
          aria: { label: rec.bookmarked ? 'Remove bookmark' : 'Bookmark this shuffle', pressed: String(!!rec.bookmarked) },
        }, rec.bookmarked ? '★' : '☆'),
        ...vaultArt(rec.hash, rec.bestHand, winningCards(rec), HAND_EMBLEM[rec.bestHand] ?? '·'),
        h('span', { class: 'fx-prod__tag' }, `+${formatMoney(rec.score)}`),
        rec.momentId ? h('span', { class: 'fx-prod__stack' }, 'MOMENT') : null,
      ),
      cardInfo(rec.bestHand,
        rec.momentId ? h('p', { class: 'fx-prod__effect' }, rec.momentId.replace(/_/g, ' ')) : null,
        h('p', { class: 'fx-prod__desc' }, `Deck ${rec.lineId + 1} · ${dealtAt(rec)}`)),
      h('button', { class: 'fx-prod__act', type: 'button', dataset: { view: rec.hash } },
        h('b', {}, 'VIEW'), h('span', {}, 'all 52 cards')),
    );
  }

  /** The highest-scoring line ever, laid out in full. */
  function bestLineShelf(): HTMLElement {
    const a = state.shuffleArchive;
    const rec = a.bestLine;
    if (!rec) {
      return h('div', { class: 'fx-shop__empty' },
        h('b', {}, 'NO BEST LINE YET'),
        h('span', {}, 'Your highest-scoring line from a single shuffle will be laid out here.'));
    }
    const { deck, hands } = deckLayout(rec);
    return shelf({
      slug: 'bestline',
      title: 'Best Line Ever',
      layout: 'free',
      body: tagBox('ONE LINE, ONE SHUFFLE', 'gold', h('div', { class: 'fx-bestline' },
        h('b', { class: 'fx-bestline__score' }, `+${formatMoney(rec.score)}`),
        h('p', { class: 'fx-bestline__what' }, h('span', {}, 'Best hand: '), `${rec.bestHand} · Deck ${rec.lineId + 1} · ${dealtAt(rec)}`),
        // Older saves kept the record score but not always its cards.
        rec.score < a.bestScore
          ? h('p', { class: 'fx-bestline__note' }, `Your record is +${formatMoney(a.bestScore)}, but its cards weren't saved back then. This is the best line still on file.`)
          : null,
        deck, hands)),
    });
  }

  // Auto-shuffle can add records many times a second; rebuilding up to
  // 250 cards each time froze the tab. New records show at most every 4s.
  let headShown: string | undefined;
  /** Cards drawn per filter; SHOW MORE adds another page. */
  const PAGE = 48;
  let limit = PAGE;
  let headAt = 0;
  const view = liveRender({
    state, root, host,
    key: () => {
      if (filter === 'best') return JSON.stringify([filter, state.shuffleArchive.bestLine?.hash]);
      const recs = state.shuffleArchive.records;
      const head = recs[0]?.hash;
      const now = performance.now();
      if (head !== headShown && (headShown === undefined || now - headAt >= 4000)) { headShown = head; headAt = now; }
      return JSON.stringify([filter, limit, headShown, shownHands(state.shuffleArchive), recs.filter((r) => r.bookmarked).map((r) => r.hash)]);
    },
    render: () => {
      if (filter === 'best') return [bestLineShelf()];
      const on = shownHands(state.shuffleArchive);
      const visible = recordsForFilter();
      if (!visible.length) {
        return [h('div', { class: 'fx-shop__empty' },
          h('b', {}, filter === 'bookmarked' ? 'NO BOOKMARKS YET' : !on.length ? 'NO HANDS SWITCHED ON' : filter === 'moments' ? 'NO MOMENTS YET' : 'NOTHING HERE YET'),
          h('span', {}, filter === 'bookmarked'
            ? 'Press ☆ on any shuffle to keep it here for good.'
            : !on.length ? 'Switch on a hand above to see its shuffles.'
            : on.length < ARCHIVE_HANDS.length ? 'Rare hands are saved here automatically. Switch on more hands above to see the rest.'
            : 'Shuffle the tables. Rare hands and high scores are saved here automatically.'))];
      }
      return [shelf({
        slug: 'vault',
        title: filter === 'all' ? 'Highest Scores' : filter === 'bookmarked' ? 'Bookmarked' : filter === 'moments' ? 'Moments' : 'Most Recent',
        badge: `${visible.length} SHUFFLE${visible.length === 1 ? '' : 'S'}`,
        body: [
          ...visible.slice(0, limit).map(recordCard),
          ...(visible.length > limit ? [h('button', {
            class: 'fx-prod__act fx-archive__more', type: 'button', dataset: { more: '1' },
          }, h('b', {}, 'SHOW MORE'), h('span', {}, `${visible.length - limit} more`))] : []),
        ],
      })];
    },
    live: () => {
      const a = state.shuffleArchive;
      front.setPurse(0, formatShort(a.uniqueCount), `${a.uniqueCount.toLocaleString('en-US')} found, all time`);
      front.setPurse(1, `+${formatMoney(a.bestScore)}`);
      front.setPurse(2, String(a.records.length));
      const on = shownHands(a);
      handBar.hidden = filter === 'best' || filter === 'bookmarked';
      for (const x of switches) {
        const lit = on.includes(x.type);
        x.el.classList.toggle('is-on', lit);
        x.el.setAttribute('aria-pressed', String(lit));
      }
      filters.sync(filter, {
        bookmarked: `BOOKMARKED (${a.records.filter((r) => r.bookmarked).length})`,
        moments: `MOMENTS (${a.records.filter((r) => r.momentId && on.includes(r.bestHand)).length})`,
      });
    },
  });

  host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-more]')) { limit += PAGE; view.refresh(); return; }
    const mark = t.closest<HTMLElement>('[data-mark]');
    if (mark) {
      toggleBookmark(state.shuffleArchive, mark.dataset.mark!);
      state.markChanged();
      return;
    }
    const v = t.closest<HTMLElement>('[data-view]');
    if (v) {
      const rec = state.shuffleArchive.records.find((r) => r.hash === v.dataset.view);
      if (rec) {
        const emblem = HAND_EMBLEM[rec.bestHand] ?? '·';
        openShuffleModal(rec, emblem, vaultArt(rec.hash, rec.bestHand, winningCards(rec), emblem)[0] ?? null);
      }
    }
  });

  const offCompact = compactCards(root, { key: 'hash' });
  const pager = phonePager(root, { id: 'archive', shelves: {} });
  (root as { __cleanup?: () => void }).__cleanup = () => { view.off(); offCompact(); pager.off(); };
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
