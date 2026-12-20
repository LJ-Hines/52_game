import type { HandType } from '../core/types';

/** CSS colour for each hand type (tokens in styles/tokens.css). Used for
 *  card strips, bars and tags so a hand always reads in the same colour. */
const HAND_COLOR_VAR: Partial<Record<HandType, string>> = {
  'High Card': 'var(--text-dim)',
  'One Pair': 'var(--hand-one-pair)',
  'Two Pair': 'var(--hand-two-pair)',
  'Three of a Kind': 'var(--hand-three)',
  'Straight': 'var(--hand-straight)',
  'Flush': 'var(--hand-flush)',
  'Full House': 'var(--hand-full-house)',
  'Four of a Kind': 'var(--hand-four)',
  'Straight Flush': 'var(--hand-straight-flush)',
  'Royal Flush': 'var(--hand-royal)',
};

export function handColor(type: HandType | string): string {
  return HAND_COLOR_VAR[type as HandType] ?? 'var(--accent-gold)';
}
