import type { ListOrder, RowFacts, ViewSort } from '../shared/list-signal';

export interface RowShelf {
  head: RowFacts[];
  tail: RowFacts[];
  rows?: readonly RowFacts[];
}

export type ListOrders = Pick<ListOrder, 'descending' | 'ascending'>;

interface Place {
  index: number;
  row: RowFacts;
}

interface PricedPlace extends Place {
  price: number | null;
}

export const rowAt = ({ head, tail }: RowShelf, index: number): RowFacts | undefined => (index >= 0 ? head[index] : tail[-index - 1]);

const placesOf = ({ head, tail }: RowShelf): Place[] => [
  ...head.map((row, index) => ({ index, row })),
  ...tail.map((row, index) => ({ index: -index - 1, row })).reverse(),
];

const createPriceComparator =
  (isDescending: boolean) =>
  (left: { price: number | null }, right: { price: number | null }): number => {
    if (left.price === null || right.price === null) return Number(left.price === null) - Number(right.price === null);
    return isDescending ? right.price - left.price : left.price - right.price;
  };

export function priceRanks(prices: readonly (number | null)[], isDescending: boolean): number[] {
  const ranks: number[] = new Array<number>(prices.length);
  prices
    .map((price, index) => ({ price, index }))
    .sort(createPriceComparator(isDescending))
    .forEach(({ index }, rank) => {
      ranks[index] = rank;
    });
  return ranks;
}

const indexesOf = (places: readonly Place[]): number[] => places.map(({ index }) => index);

export function listOrders(shelf: RowShelf, sort: ViewSort, isShown: (row: RowFacts) => boolean, priceOf: (row: RowFacts) => number | null): ListOrders {
  const shown = placesOf(shelf).filter(({ row }) => isShown(row));
  if (sort === 'site') return { descending: indexesOf(shown), ascending: indexesOf(shown).reverse() };
  const priced: PricedPlace[] = shown.map((place) => ({ ...place, price: priceOf(place.row) }));
  return { descending: indexesOf([...priced].sort(createPriceComparator(true))), ascending: indexesOf([...priced].sort(createPriceComparator(false))) };
}
