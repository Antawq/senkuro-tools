import { describe, expect, it } from 'vitest';

import { listOrders, priceRanks, type RowShelf } from '../utils/lists/list-order';
import type { RowFacts } from '../utils/shared/list-signal';

const prices: Record<string, number> = { cheap: 1.5, mid: 20, dear: 300, twin: 20, free: 0 };

const factsOf = (slug: string | null): RowFacts => ({ slug, cardId: null, rank: null, name: null, names: null, isShard: false, isLocked: false });

const priceOf = ({ slug }: RowFacts): number | null => prices[slug ?? ''] ?? null;

const shown = (slugs: (string | null)[], isDescending: boolean): (string | null)[] => {
  const slugsInOrder: (string | null)[] = [];
  priceRanks(
    slugs.map((slug) => prices[slug ?? ''] ?? null),
    isDescending
  ).forEach((rank, index) => {
    slugsInOrder[rank] = slugs[index] ?? null;
  });
  return slugsInOrder;
};

describe('priceRanks', () => {
  it('puts the most expensive first when descending and the cheapest first when ascending', () => {
    expect(shown(['mid', 'dear', 'cheap'], true)).toEqual(['dear', 'mid', 'cheap']);
    expect(shown(['mid', 'dear', 'cheap'], false)).toEqual(['cheap', 'mid', 'dear']);
  });

  it('keeps the order it was given among equal prices, whichever way it runs', () => {
    expect(shown(['twin', 'dear', 'mid'], true)).toEqual(['dear', 'twin', 'mid']);
    expect(shown(['twin', 'cheap', 'mid'], false)).toEqual(['cheap', 'twin', 'mid']);
  });

  it('keeps cards without a price at the end, whichever way it runs, and counts zero as a price', () => {
    const slugs = ['nope', 'cheap', null, 'free', 'also-nope'];
    expect(shown(slugs, true)).toEqual(['cheap', 'free', 'nope', null, 'also-nope']);
    expect(shown(slugs, false)).toEqual(['free', 'cheap', 'nope', null, 'also-nope']);
  });

  it('gives every card its own place, from zero up', () => {
    expect([...priceRanks([20, null, 300, 20, null], true)].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4]);
    expect(priceRanks([], true)).toEqual([]);
  });
});

describe('listOrders', () => {
  const shelf: RowShelf = { head: ['mid', 'nope', 'dear'].map(factsOf), tail: ['free', 'twin', null, 'cheap'].map(factsOf) };
  const named = (indexes: number[]): (string | null)[] => indexes.map((index) => (index >= 0 ? shelf.head[index] : shelf.tail[-index - 1])?.slug ?? null);
  const everyRow = () => true;
  const isPriced = (row: RowFacts) => priceOf(row) !== null;

  it('keeps the order of the site, the rows of the far end last and counted from the end, and turns it around for the other direction', () => {
    const orders = listOrders(shelf, 'site', everyRow, priceOf);
    expect(orders.descending).toEqual([0, 1, 2, -4, -3, -2, -1]);
    expect(named(orders.descending)).toEqual(['mid', 'nope', 'dear', 'cheap', null, 'twin', 'free']);
    expect(orders.ascending).toEqual([...orders.descending].reverse());
  });

  it('orders the rows by price in both directions, what has no price last and equal prices as the site has them', () => {
    const orders = listOrders(shelf, 'price', everyRow, priceOf);
    expect(named(orders.descending)).toEqual(['dear', 'mid', 'twin', 'cheap', 'free', 'nope', null]);
    expect(named(orders.ascending)).toEqual(['free', 'cheap', 'mid', 'twin', 'dear', 'nope', null]);
  });

  it('leaves out the rows that are not shown, in either order', () => {
    expect(named(listOrders(shelf, 'site', isPriced, priceOf).descending)).toEqual(['mid', 'dear', 'cheap', 'twin', 'free']);
    expect(named(listOrders(shelf, 'price', isPriced, priceOf).ascending)).toEqual(['free', 'cheap', 'mid', 'twin', 'dear']);
    expect(listOrders(shelf, 'price', () => false, priceOf)).toEqual({ descending: [], ascending: [] });
  });

  it('looks the price of each card up once, not once per comparison', () => {
    const seen: RowFacts[] = [];
    listOrders(shelf, 'price', everyRow, (row) => (seen.push(row), priceOf(row)));
    expect(seen).toHaveLength(7);
  });
});
