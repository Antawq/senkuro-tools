import { describe, expect, it } from 'vitest';

import { createListWalk, type ListWalk } from '../utils/shared/list-walk';
import { cardIds, pageFrom } from './helpers/two-ended-list';

const PAGE_SIZE = 10;

const createWalk = () => createListWalk<string>((id) => (id === '' ? null : id));

const walkWhole = (walk: ListWalk<string>, ids: readonly string[]): number => {
  let rounds = 0;
  while (!walk.isDone()) {
    rounds += 1;
    const { head, tail } = walk.cursors();
    walk.take(pageFrom(ids, head, 'head', PAGE_SIZE), pageFrom(ids, tail, 'tail', PAGE_SIZE));
  }
  return rounds;
};

describe('createListWalk', () => {
  it('reads a list from both ends and gives the rows back in the order of the list', () => {
    const ids = cardIds(57);
    const walk = createWalk();
    expect(walkWhole(walk, ids)).toBe(3);
    expect(walk.rows()).toEqual(ids);
  });

  it.each([0, 1, 9, 10, 11, 19, 20, 21, 40])('has every row of a list of %i once', (count) => {
    const ids = cardIds(count);
    const walk = createWalk();
    walkWhole(walk, ids);
    expect(walk.rows()).toEqual(ids);
  });

  it('starts at both ends without a cursor and goes on from the last row of each', () => {
    const ids = cardIds(57);
    const walk = createWalk();
    expect(walk.cursors()).toEqual({ head: null, tail: null });
    walk.take(pageFrom(ids, null, 'head', PAGE_SIZE), pageFrom(ids, null, 'tail', PAGE_SIZE));
    expect(walk.cursors()).toEqual({ head: 'card-10', tail: 'card-48' });
  });

  it('tells which rows are new at each end, so a reader can show them before the rest is there', () => {
    const ids = cardIds(24);
    const walk = createWalk();
    const first = walk.take(pageFrom(ids, null, 'head', PAGE_SIZE), pageFrom(ids, null, 'tail', PAGE_SIZE));
    expect(first).toEqual({ head: ids.slice(0, 10), tail: ids.slice(14).reverse() });
    const { head, tail } = walk.cursors();
    const second = walk.take(pageFrom(ids, head, 'head', PAGE_SIZE), pageFrom(ids, tail, 'tail', PAGE_SIZE));
    expect(second).toEqual({ head: ids.slice(10, 14), tail: [] });
  });

  it('counts what it has and what the server says there is', () => {
    const ids = cardIds(57);
    const walk = createWalk();
    expect([walk.loadedCount(), walk.totalCount()]).toEqual([0, null]);
    walk.take(pageFrom(ids, null, 'head', PAGE_SIZE), pageFrom(ids, null, 'tail', PAGE_SIZE));
    expect([walk.loadedCount(), walk.totalCount()]).toEqual([20, 57]);
  });

  it('is done when the ends meet even if the total counts a row the server never gives', () => {
    const ids = cardIds(35);
    const walk = createWalk();
    let rounds = 0;
    while (!walk.isDone() && rounds < 10) {
      rounds += 1;
      const { head, tail } = walk.cursors();
      walk.take({ ...pageFrom(ids, head, 'head', PAGE_SIZE), totalCount: 36 }, { ...pageFrom(ids, tail, 'tail', PAGE_SIZE), totalCount: 36 });
    }
    expect(rounds).toBe(2);
    expect(walk.rows()).toEqual(ids);
  });

  it('goes on when one card moves to the other end while most of the list is still unread', () => {
    const ids = cardIds(57);
    const walk = createWalk();
    walk.take(pageFrom(ids, null, 'head', PAGE_SIZE), pageFrom(ids, null, 'tail', PAGE_SIZE));
    const { head, tail } = walk.cursors();
    const headPage = pageFrom(ids, head, 'head', PAGE_SIZE);
    walk.take({ ...headPage, rows: ['card-57', ...headPage.rows.slice(1)] }, pageFrom(ids, tail, 'tail', PAGE_SIZE));
    expect(walk.isDone()).toBe(false);
  });

  it('is done when a page promises more but names no cursor', () => {
    const walk = createWalk();
    walk.take({ rows: ['a'], hasNextPage: true, endCursor: null, totalCount: 5 }, { rows: ['b'], hasNextPage: true, endCursor: 'b', totalCount: 5 });
    expect(walk.isDone()).toBe(true);
  });

  it('leaves out a row without a key and a row it already has', () => {
    const walk = createWalk();
    walk.take(
      { rows: ['a', '', 'a', 'b'], hasNextPage: false, endCursor: null, totalCount: 2 },
      { rows: ['b', 'a'], hasNextPage: false, endCursor: null, totalCount: 2 }
    );
    expect(walk.rows()).toEqual(['a', 'b']);
  });
});
