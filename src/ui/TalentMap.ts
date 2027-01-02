/**
 * TalentMap: the felt the talents are laid out on, as playing cards (game/talentMap.ts
 * has where). Drag to move, wheel or pinch to zoom, and a button for each suit.
 *
 * Built once and kept: the ledger round it is drawn again at every change, and moves
 * this into the new page, so the view stays where the player left it. `paint` only
 * touches what changed.
 */
import { ANGEL_UPGRADES, angelUpgradeCost, perkLevel, type AngelUpgradeDef, type TalentRoute } from '../game/angelPrestige';
import type { Purchases } from '../game/purchase';
import type { GameState } from '../game/state';
import { kingNow } from '../game/talentFx';
import { TALENT_LINKS, TALENT_SPOTS, type TalentSuit } from '../game/talentMap';
import { h } from '../utils/dom';
import { talentArt } from './art/talentArt';

const SUITS: readonly TalentSuit[] = ['spade', 'heart', 'diamond', 'club'];
export const GLYPH: Record<TalentSuit, string> = { spade: '♠\uFE0E', heart: '♥\uFE0E', diamond: '♦\uFE0E', club: '♣\uFE0E' };
const SUIT: Record<TalentSuit, { at: readonly [number, number]; name: string; sub: string }> = {
  spade: { at: [-730, -760], name: 'THE DEAL', sub: 'hands and speed' },
  heart: { at: [730, -760], name: 'THE HOUSE', sub: 'staff and guests' },
  diamond: { at: [730, 760], name: 'THE VAULT', sub: 'cash and jackpots' },
  club: { at: [-730, 760], name: 'THE FLOOR', sub: 'tables and decks' },
};
const isRed = (s: TalentSuit | null): boolean => s === 'heart' || s === 'diamond';
/** "Automation: Tip Runs" is just "Tip Runs" on its card. */
export const shortName = (d: AngelUpgradeDef): string => d.name.replace(/^Automation: /, '');

// ── The suits behind the cards ───────────────────────────────────────────
const TAU = Math.PI * 2;
/** Each suit's outline round (0, 0), t from 0 to TAU. */
const CURVE: Record<TalentSuit, (t: number) => [number, number]> = {
  heart: (t) => [16 * Math.sin(t) ** 3 * 34, -(13 * Math.cos(t) - 4.2 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * 34],
  spade: (t) => { const [x, y] = CURVE.heart(t); return [x, -y - 60]; },
  diamond: (t) => {
    const P = [[0, -600], [500, 0], [0, 600], [-500, 0]] as const;
    const a = (t / TAU) * 4, i = Math.floor(a) % 4, f = a % 1;
    const p = P[i]!, q = P[(i + 1) % 4]!, k = 1 - 0.16 * Math.sin(f * Math.PI);
    return [(p[0] + (q[0] - p[0]) * f) * k, (p[1] + (q[1] - p[1]) * f) * k];
  },
  club: (t) => {
    let m = 0;
    const dx = Math.sin(t), dy = -Math.cos(t);
    for (const [x, y] of [[0, -265], [-280, 150], [280, 150]] as const) {
      const b = dx * x + dy * y, d = b * b - (x * x + y * y - 285 * 285);
      if (d >= 0) m = Math.max(m, b + Math.sqrt(d));
    }
    return [dx * m, dy * m];
  },
};
function outline(s: TalentSuit): string {
  const [cx, cy] = SUIT[s].at;
  const pts: string[] = [];
  for (let i = 0; i < 180; i++) { const [x, y] = CURVE[s]((i / 180) * TAU); pts.push(`${(cx + x).toFixed()} ${(cy + y).toFixed()}`); }
  const foot = cy + (s === 'club' ? 600 : 640);
  const stem = s === 'spade' || s === 'club' ? `<path d="M${cx - 35} ${cy + 60}L${cx - 170} ${foot}H${cx + 170}L${cx + 35} ${cy + 60}Z"/>` : '';
  return `${stem}<path d="M${pts.join('L')}Z"/>`;
}

// ── The map ──────────────────────────────────────────────────────────────
/** What the map reaches either side of the joker. */
const HALF = { x: 1400, y: 1620 };
const MAX_ZOOM = 1.3;
/** Zoomed out past this, names and prices give way to the suits' names. */
const FAR = 0.3;
const TAP_SLOP = 10;

interface Node { id: string; def: AngelUpgradeDef; el: HTMLButtonElement; price: HTMLElement | null; pips: HTMLElement[]; tag: HTMLElement | null }
export interface TalentMapView {
  el: HTMLElement;
  /** `way`: how the picked talent would be reached, if it's further off. */
  paint: (selected: string, way: TalentRoute | null) => void;
  /** Bring a talent to the middle, now or once the map is on screen. */
  show: (id: string) => void;
}

function make(state: GameState, purchases: Purchases): TalentMapView {
  const nodes = new Map<string, Node>();
  for (const [id, spot] of Object.entries(TALENT_SPOTS)) {
    const def = ANGEL_UPGRADES[id]!;
    const at = { left: `${spot.x}px`, top: `${spot.y}px` };
    const glyph = spot.suit ? GLYPH[spot.suit] : '$';
    if (def.step) {
      const el = h('button', { class: 'fx-tl__node is-step', type: 'button', style: at, dataset: { talent: id } }, h('i', { aria: { hidden: 'true' } }, glyph));
      nodes.set(id, { id, def, el, price: null, pips: [], tag: null });
      continue;
    }
    const pips = Array.from({ length: def.maxLevel }, () => h('i', {}));
    const price = h('em', {}, '');
    const tag = def.king ? h('small', { hidden: true }, 'AT WORK') : null;
    const el = h('button', {
      class: `fx-tl__node is-card${isRed(spot.suit) ? ' is-red' : ''}${def.king ? ' is-king' : 'JQ'.includes(spot.rank) ? ' is-court' : ''}${spot.suit ? '' : ' is-root'}`,
      type: 'button', style: at, dataset: { talent: id },
    },
      h('span', { class: 'fx-tl__card' },
        h('u', { aria: { hidden: 'true' } }, spot.rank, spot.suit ? h('br', {}) : null, spot.suit ? glyph : null),
        talentArt(id) ?? h('s', {}, def.icon ?? '♛'), price, h('q', {}, ...pips), tag),
      h('b', {}, shortName(def)));
    nodes.set(id, { id, def, el, price, pips, tag });
  }
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `<g class="fx-tl__suits">${SUITS.map(outline).join('')}</g>${TALENT_LINKS.map(([a, b]) => {
    const p = TALENT_SPOTS[a]!, q = TALENT_SPOTS[b]!;
    return `<line x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}"/>`;
  }).join('')}`;
  const lines = [...svg.querySelectorAll('line')];
  const sheet = h('div', { class: 'fx-tl__sheet' },
    ...SUITS.map((s) => h('div', {
      class: 'fx-tl__arm', aria: { hidden: 'true' },
      style: { left: `${SUIT[s].at[0]}px`, top: `${SUIT[s].at[1] + (SUIT[s].at[1] < 0 ? -720 : 760)}px` },
    }, h('b', {}, SUIT[s].name), h('span', {}, SUIT[s].sub))),
    ...[...nodes.values()].map((n) => n.el));
  sheet.prepend(svg);
  const view = h('div', { class: 'fx-tl__view', role: 'group', aria: { label: 'Talent map' } }, sheet);

  // ── Where we're looking: a point of the map in the middle, and a zoom ──
  let x = 0, y = 0, zoom = 0;
  /** To go to once the map has a size. */
  let goal: string | null = null;
  let W = 0, H = 0;
  const whole = (): number => Math.min(W / (HALF.x * 2), H / (HALF.y * 2));
  const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
  function place(): void {
    if (!W || !H) return;
    zoom = clamp(zoom, whole(), MAX_ZOOM);
    const rx = Math.max(0, HALF.x - W / 2 / zoom), ry = Math.max(0, HALF.y - H / 2 / zoom);
    x = clamp(x, -rx, rx); y = clamp(y, -ry, ry);
    sheet.style.transform = `translate(${(W / 2 - x * zoom).toFixed(1)}px, ${(H / 2 - y * zoom).toFixed(1)}px) scale(${zoom.toFixed(4)})`;
    view.classList.toggle('is-far', zoom < FAR);
  }
  /** Zoom by `f`, keeping the spot under (px, py) where it is. */
  function zoomAt(f: number, px = W / 2, py = H / 2): void {
    const to = clamp(zoom * f, whole(), MAX_ZOOM);
    x += (px - W / 2) * (1 / zoom - 1 / to);
    y += (py - H / 2) * (1 / zoom - 1 / to);
    zoom = to;
    place();
  }
  const near = (): number => (W < 560 ? 0.38 : 0.45);
  function look(tx: number, ty: number, z: number): void { x = tx; y = ty; zoom = z; place(); }
  function show(id: string): void {
    const at = TALENT_SPOTS[id];
    if (!at) return;
    if (!W || !view.isConnected) { goal = id; return; }
    look(at.x, at.y, Math.max(near(), zoom));
  }
  new ResizeObserver(() => {
    const first = !W;
    W = view.clientWidth; H = view.clientHeight;
    if (!W || !H) return;
    if (first && !zoom) zoom = near();
    if (goal) { const id = goal; goal = null; show(id); } else place();
  }).observe(view);

  // ── Fingers, mouse and wheel ──
  const held = new Map<number, [number, number]>();
  let moved = 0, gap = 0, calm = 0;
  /** While it moves the sheet is a picture of its own; afterwards it's drawn sharp again. */
  const lift = (): void => {
    view.classList.add('is-moving');
    window.clearTimeout(calm);
    calm = window.setTimeout(() => view.classList.remove('is-moving'), 160);
  };
  view.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!held.size) moved = 0;
    held.set(e.pointerId, [e.clientX, e.clientY]);
    gap = 0;
  });
  window.addEventListener('pointermove', (e) => {
    const was = held.get(e.pointerId);
    if (!was) return;
    const dx = e.clientX - was[0], dy = e.clientY - was[1];
    held.set(e.pointerId, [e.clientX, e.clientY]);
    moved += Math.abs(dx) + Math.abs(dy);
    if (held.size > 1) {
      const [a, b] = [...held.values()] as [[number, number], [number, number]];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const box = view.getBoundingClientRect();
      const s = box.width / W || 1; // (the whole page can be scaled up on big screens)
      x -= dx / 2 / s / zoom; y -= dy / 2 / s / zoom;
      if (gap) zoomAt(d / gap, ((a[0] + b[0]) / 2 - box.left) / s, ((a[1] + b[1]) / 2 - box.top) / s); else place();
      gap = d;
      moved = 99;
    } else if (moved > TAP_SLOP) {
      const s = view.getBoundingClientRect().width / W || 1;
      x -= dx / s / zoom; y -= dy / s / zoom;
      place();
    } else return;
    lift();
  });
  const drop = (e: PointerEvent): void => { held.delete(e.pointerId); gap = 0; };
  window.addEventListener('pointerup', drop);
  window.addEventListener('pointercancel', drop);
  view.addEventListener('wheel', (e) => {
    e.preventDefault();
    const box = view.getBoundingClientRect();
    const s = box.width / W || 1;
    zoomAt(Math.exp(-e.deltaY * 0.0015), (e.clientX - box.left) / s, (e.clientY - box.top) / s);
    lift();
  }, { passive: false });
  // The end of a drag isn't a tap. Far out, a tap goes closer: the cards are too small to pick.
  view.addEventListener('click', (e) => {
    if (!e.detail) return; // from the keyboard
    if (moved > TAP_SLOP) { e.stopPropagation(); e.preventDefault(); return; }
    if (zoom >= FAR) return;
    e.stopPropagation();
    const box = view.getBoundingClientRect();
    const s = box.width / W || 1;
    look(x + ((e.clientX - box.left) / s - W / 2) / zoom, y + ((e.clientY - box.top) / s - H / 2) / zoom, near());
  }, true);
  // Tabbing through the talents brings each one into view.
  let tabbing = false;
  window.addEventListener('keydown', (e) => { tabbing = e.key === 'Tab'; }, true);
  window.addEventListener('pointerdown', () => { tabbing = false; }, true);
  view.addEventListener('focusin', (e) => {
    const el = e.target as HTMLElement;
    if (tabbing && el.dataset.talent) show(el.dataset.talent);
  });
  sheet.addEventListener('animationend', (e) => (e.target as HTMLElement).closest('.is-flash')?.classList.remove('is-flash'));

  const nav = (label: string, text: string, cls: string, go: () => void): HTMLElement =>
    h('button', { class: cls, type: 'button', title: label, aria: { label }, onClick: go }, text);
  const el = h('div', { class: 'fx-tl__map' },
    h('div', { class: 'fx-tl__nav' },
      nav('The whole map', 'ALL', 'is-wide', () => look(0, 0, 0)),
      ...SUITS.map((s) => nav(SUIT[s].name, GLYPH[s], isRed(s) ? 'is-red' : '', () =>
        look(...SUIT[s].at, Math.max(FAR + 0.01, Math.min(W / 1260, H / 1340))))),
      nav('Zoom out', '−', 'is-zoom', () => zoomAt(0.74)),
      nav('Zoom in', '+', 'is-zoom', () => zoomAt(1.35))),
    view);

  const flip = (e: Element, cls: string, on: boolean): void => { if (e.classList.contains(cls) !== on) e.classList.toggle(cls, on); };
  function paint(selected: string, way: TalentRoute | null): void {
    const levels = state.angel.levels;
    const at = kingNow(state);
    const on = new Set(way?.path);
    if (way?.from) on.add(way.from);
    for (const n of nodes.values()) {
      const lvl = perkLevel(levels, n.id);
      const c = lvl >= n.def.maxLevel ? null : purchases.canBuyAngelUpgrade(n.id);
      flip(n.el, 'is-owned', lvl > 0);
      flip(n.el, 'is-full', !c);
      flip(n.el, 'is-locked', !!c?.locked);
      flip(n.el, 'is-ready', !!c?.ok);
      flip(n.el, 'is-way', on.has(n.id));
      const say = `${n.def.name}${n.def.maxLevel > 1 ? `, level ${lvl} of ${n.def.maxLevel}` : ''}, ${!c ? 'learned' : c.locked ? 'locked' : c.ok ? 'ready to learn' : 'open'}`;
      if (n.el.getAttribute('aria-label') !== say) n.el.setAttribute('aria-label', say);
      const pick = String(n.id === selected);
      if (n.el.getAttribute('aria-pressed') !== pick) n.el.setAttribute('aria-pressed', pick);
      if (n.price) {
        n.price.hidden = !c;
        const t = c ? String(angelUpgradeCost(n.def, lvl)) : '';
        if (n.price.textContent !== t) n.price.textContent = t;
      }
      n.pips.forEach((p, i) => flip(p, 'is-on', i < lvl));
      if (n.tag) n.tag.hidden = n.id !== at;
    }
    TALENT_LINKS.forEach(([a, b], i) => {
      const A = perkLevel(levels, a) > 0, B = perkLevel(levels, b) > 0;
      const cls = A && B ? 'is-on' : on.has(a) && on.has(b) ? 'is-way' : A || B ? 'is-near' : '';
      if ((lines[i]!.getAttribute('class') ?? '') !== cls) lines[i]!.setAttribute('class', cls);
    });
  }
  return { el, paint, show };
}

let map: TalentMapView | null = null;
/** The one map. */
export function talentMapView(state: GameState, purchases: Purchases): TalentMapView {
  return (map ??= make(state, purchases));
}
