import { CARD_LINK, slugFromHref } from '../shared/cards';
import { writeAttribute } from '../shared/dom';
import { priceRanks } from './list-order';
import { priceOf, type PriceSource } from './row-filter';
import { CARD, STATE_ATTRIBUTE, type GridState } from './sort-dom';

const slugOf = (card: HTMLElement | undefined): string | null => slugFromHref(card?.querySelector(CARD_LINK)?.getAttribute('href'));

export const cardsOf = (results: HTMLElement): HTMLElement[] =>
  [...results.children].filter((child): child is HTMLElement => child instanceof HTMLElement && child.matches(CARD));

export function orderCards(cards: HTMLElement[], source: PriceSource, isDescending: boolean): void {
  const ranks = priceRanks(
    cards.map((card) => priceOf({ slug: slugOf(card) }, source)),
    isDescending
  );
  cards.forEach((card, index) => {
    const orderValue = String(ranks[index]);
    if (card.style.order !== orderValue) card.style.order = orderValue;
  });
}

export const clearOrder = (cards: HTMLElement[]): void =>
  cards.forEach((card) => {
    if (card.style.order !== '') card.style.removeProperty('order');
  });

export const markState = (grid: HTMLElement, state: GridState | null): void => writeAttribute(grid, STATE_ATTRIBUTE, state);
