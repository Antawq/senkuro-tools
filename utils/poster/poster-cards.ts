import { selectionKeyOf } from '../shared/selection-signal';
import type { CardRef } from '../shared/trade-value';

export interface SelectedCard {
  slug: string;
  quantity: number;
  shard?: boolean;
}

const MORE_OPTIONS_BUTTON = 'button[aria-label="more options"]';

export function toPosterCards(cards: readonly CardRef[]): SelectedCard[] {
  const seen = new Set<string>();
  return cards.flatMap(({ slug, quantity, shard }) => {
    const key = selectionKeyOf(slug, shard);
    if (!slug || seen.has(key)) return [];
    seen.add(key);
    return [shard ? { slug, quantity, shard } : { slug, quantity }];
  });
}

export const canSelectCards = (toolbar: Element): boolean => toolbar.querySelector(MORE_OPTIONS_BUTTON) !== null;
