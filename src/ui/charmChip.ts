/** One Lucky Charm as a chip: its picture, what it covers, its bonus and its
 *  rarity. Used in the Manage tab and a table's charms window. */
import { RARITIES, RARITY_ORDER, charmColor, charmLabel, charmName, charmPct, charmText, type LuckyCharm } from '../game/luckyCharms';
import { h } from '../utils/dom';
import { charmArt } from './art/charmArt';

const rarityRank = (c: LuckyCharm): number => RARITY_ORDER.indexOf(c.rarity);
/** Best first. */
export const sortCharms = (a: LuckyCharm, b: LuckyCharm): number => rarityRank(b) - rarityRank(a) || a.id - b.id;

export function charmChip(c: LuckyCharm, removable: boolean): HTMLElement {
  const d = RARITIES[c.rarity];
  return h('div', { class: `fx-charm is-${c.rarity}`, dataset: { charm: String(c.id) }, style: { '--rc': d.color, '--hc': charmColor(c.target) }, title: `${d.label} ${charmName(c)} · ${charmText(c)} on its table` },
    charmArt(c.target),
    h('span', { class: 'fx-charm__txt' },
      h('b', {}, charmLabel(c.target)),
      h('span', { class: 'fx-charm__pct' }, charmPct(c), h('small', {}, d.label.toUpperCase()))),
    removable ? h('button', { class: 'fx-charm__x', type: 'button', title: 'Take it off this table', aria: { label: `Take the ${charmName(c)} off this table` }, dataset: { unassign: String(c.id) } }, '✕') : null,
  );
}
