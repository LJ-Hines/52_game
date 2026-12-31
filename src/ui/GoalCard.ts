/**
 * GoalCard: the look shared by the two cards on the Game tab, CURRENT
 * ACHIEVEMENT and NEXT STEP (styles/goal-cards.css).
 *
 *   ┌ NEXT STEP ───── STEP 7/67 › ┐
 *   │ [picture]  Buy Multi-Hand   │   what to do
 *   │            for Table 1      │
 *   │ WHERE  In the Shop          │   what it wins, or where it's done
 *   │ [$1.20K ▓▓▓▓▓▓░░░░░ $5.00K] │   how far, on the bar itself
 *   └─────────────────────────────┘
 *
 * What you have starts at the bar's left end and the goal stands at its right
 * end, so neither moves when the numbers change.
 */
import { h } from '../utils/dom';
import { nowAndThen } from './flicker';
import { windowArt } from './art/cardArt';

export interface GoalMeter {
  /** 0..1 */
  pct: number;
  have: string;
  goal: string;
  /** Said across a full bar instead of the numbers. */
  full?: string;
}
export interface GoalCardView {
  /** Before the number in the corner ("STEP"): only its first letter on narrow phones. */
  kind: string;
  place: string;
  /** Picture (ui/art/cardArt.ts), and the symbol if there's none. */
  art: string;
  icon: string;
  /** Small line over the text, for a name. */
  name: string;
  text: string;
  /** The bottom line: a coloured word, then the rest. */
  noteTag: string;
  note: string;
  /** null: nothing to measure, so no bar. */
  meter: GoalMeter | null;
  title: string;
  /** Can be done right now. */
  ready?: boolean;
}

export interface GoalCard {
  el: HTMLButtonElement;
  paint(v: GoalCardView): void;
  destroy(): void;
}

export function GoalCard(o: { class: string; tag: HTMLElement; onClick: () => void }): GoalCard {
  const span = (cls: string, ...kids: Node[]): HTMLElement => h('span', { class: `fx-gc__${cls}` }, ...kids);
  const kind = span('kind'), place = span('place');
  const pic = span('pic');
  const name = span('name'), text = span('text');
  const noteTag = h('b', {}), note = h('span', {});
  const noteRow = span('note', noteTag, note);
  const fill = span('fill'), have = span('have'), goal = span('goal'), full = span('full');
  const meter = span('meter', fill, have, goal, full);
  const el = h('button', { class: `fx-gc ${o.class}`, type: 'button', onClick: o.onClick },
    o.tag, span('corner', kind, place), pic, span('body', name, text), noteRow, meter) as HTMLButtonElement;
  const stopShine = nowAndThen(fill, [{ transform: 'translateX(-60px)' }, { transform: 'translateX(340px)' }], 1280, 3200, '::after');

  const set = (n: HTMLElement, t: string): void => { if (n.textContent !== t) n.textContent = t; };
  let art = '';
  return {
    el,
    destroy: stopShine,
    paint(v) {
      set(kind, v.kind);
      set(place, v.place);
      if (art !== v.art + v.icon) {
        art = v.art + v.icon;
        pic.replaceChildren(...windowArt(v.art, v.icon).filter((x): x is HTMLElement => x !== null));
      }
      set(name, v.name);
      set(text, v.text);
      set(noteTag, v.noteTag);
      set(note, v.note);
      noteRow.hidden = !v.note;
      meter.hidden = !v.meter;
      if (v.meter) {
        const w = `${Math.round(Math.min(1, v.meter.pct) * 100)}%`;
        if (fill.style.width !== w) fill.style.width = w;
        const said = v.meter.full ?? '';
        set(have, said ? '' : v.meter.have);
        set(goal, said ? '' : v.meter.goal);
        set(full, said);
      }
      // Long words get the picture's room on phones, a second line on computers.
      el.classList.toggle('is-wordy', v.text.length > (v.name ? 32 : 46));
      el.classList.toggle('is-two', v.text.length > 22);
      el.classList.toggle('is-two-wide', v.text.length > 30);
      el.classList.toggle('is-ready', !!v.ready);
      if (el.title !== v.title) el.title = v.title;
    },
  };
}
