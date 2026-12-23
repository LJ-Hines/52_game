/**
 * The game's one "box with a heading": a wooden frame with a small coloured
 * tag sitting on its top edge (styles/tagbox.css).
 *
 *   ┌ YOUR TAKE ────────────┐
 *   │ +$1.00M               │
 *   └───────────────────────┘
 *
 * Use tagBox() for a plain box. When the box must be something else (a
 * button, a live meter), put `fx-tagbox` on it and add a boxTag() inside.
 */
import { h } from '../utils/dom';

/** Tag colours; leave out for brass. */
export type TagTone = 'brass' | 'green' | 'mint' | 'plum' | 'silver' | 'red' | 'gold';

export const tagBoxClass = (tone: TagTone = 'brass'): string => `fx-tagbox fx-tagbox--${tone}`;

/** The heading tag on its own. */
export const boxTag = (text: string, el: 'h3' | 'h4' | 'small' | 'strong' = 'strong'): HTMLElement =>
  h(el, { class: 'fx-tagbox__tag' }, text);

export function tagBox(tag: string, tone: TagTone, ...body: (Node | string | null)[]): HTMLElement {
  return h('section', { class: tagBoxClass(tone) }, boxTag(tag, 'h3'), ...body);
}
