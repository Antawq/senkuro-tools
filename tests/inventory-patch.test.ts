import { describe, expect, it } from 'vitest';

import { Client, gql, makeErrorResult, makeResult, type OperationResult } from '@urql/core';

import {
  cardKeyOf,
  isForgeSuccess,
  patchRowsAfterForge,
  patchRowsAfterLock,
  readForgeChange,
  readLockChange,
  rowKeyOf,
  type ForgedInventory,
} from '../utils/inventory/inventory-patch';
import type { Variables } from '../utils/inventory/list-families';
import type { Row, RowNode } from '../utils/inventory/price-crawl';

const operations = new Client({ url: 'https://api.senkuro.me/graphql', exchanges: [] });

const mutationResult = (name: string, variables: Variables, data: Record<string, unknown> | null, error?: Error): OperationResult => {
  const operation = operations.createRequestOperation('mutation', {
    key: 1,
    query: gql(`mutation ${name}($input: ID) { ${name}(input: $input) { __typename } }`),
    variables,
  });
  return error ? makeErrorResult(operation, error) : makeResult(operation, { data });
};

const nodeOf = (
  id: string,
  {
    rank = 'C',
    modifier = 0,
    quantity = 1,
    locked = false,
    shard = modifier === 1,
    animated = false,
    explicit = false,
  }: {
    rank?: string;
    modifier?: number;
    quantity?: number;
    locked?: boolean;
    shard?: boolean;
    animated?: boolean;
    explicit?: boolean;
  } = {}
): RowNode => ({
  __typename: 'UserCard',
  userId: 'CARD:1',
  cardId: id,
  modifier,
  quantity,
  locked,
  shard,
  card: { id, slug: `slug-${id}`, rank, animated, explicit },
});

const rowOf = (id: string, extra?: Parameters<typeof nodeOf>[1]): Row => ({
  __typename: 'UserCardEdge',
  node: nodeOf(id, extra),
});

const idsOf = (rows: readonly Row[]): string[] =>
  rows.map((row) => `${typeof row.node.card?.id === 'string' ? row.node.card.id : ''}:${typeof row.node.modifier === 'number' ? row.node.modifier : 0}`);

const forgeDiff = (partial: Partial<ForgedInventory> = {}): ForgedInventory => ({
  userId: 'USER:1',
  addUserCards: [],
  updateUserCards: [],
  removeUserCards: [],
  ...partial,
});

const splitFilters: Variables = {
  userId: 'USER:1',
  orderField: 'CREATED_AT',
  orderDirection: 'DESC',
  rank: { include: [], exclude: ['F'] },
  modifier: { exclude: [1] },
  animated: false,
  explicit: null,
};

describe('cardKeyOf and rowKeyOf', () => {
  it('combines card id with modifier defaulting missing modifier to 0', () => {
    expect(cardKeyOf('CARD:1', 0)).toBe('CARD:1:0');
    expect(cardKeyOf('CARD:1', 1)).toBe('CARD:1:1');
    expect(cardKeyOf('CARD:1', undefined)).toBe('CARD:1:0');
    expect(cardKeyOf('', 0)).toBeNull();
    expect(cardKeyOf(null, 0)).toBeNull();
    expect(rowKeyOf(rowOf('CARD:2', { modifier: 1 }))).toBe('CARD:2:1');
  });
});

describe('readForgeChange and readLockChange', () => {
  it('reads valid forge diffs and returns null when diff arrays are absent or mutation failed', () => {
    const valid = mutationResult('forgeCards', {}, { forgeCards: { userId: 'USER:1', addUserCards: [nodeOf('n1')] } });
    expect(isForgeSuccess(valid)).toBe(true);
    expect(readForgeChange(valid)).toEqual({
      userId: 'USER:1',
      addUserCards: [nodeOf('n1')],
      updateUserCards: [],
      removeUserCards: [],
    });

    const missingArrays = mutationResult('forgeCards', {}, { forgeCards: { userId: 'USER:1' } });
    expect(isForgeSuccess(missingArrays)).toBe(true);
    expect(readForgeChange(missingArrays)).toBeNull();

    const failed = mutationResult('forgeCards', {}, null, new Error('boom'));
    expect(isForgeSuccess(failed)).toBe(false);
    expect(readForgeChange(failed)).toBeNull();
  });

  it('reads valid lock changes only when success is true', () => {
    const ok = mutationResult(
      'bulkUpdateUserCardLock',
      { input: { userId: 'USER:1', locked: true, cards: [{ cardId: 'a', modifier: 0 }] } },
      { bulkUpdateUserCardLock: { success: true } }
    );
    expect(readLockChange(ok)).toEqual({ userId: 'USER:1', locked: true, cards: [{ cardId: 'a', modifier: 0 }] });

    const refused = mutationResult(
      'bulkUpdateUserCardLock',
      { input: { userId: 'USER:1', locked: true, cards: [{ cardId: 'a', modifier: 0 }] } },
      { bulkUpdateUserCardLock: { success: false } }
    );
    expect(readLockChange(refused)).toBeNull();
  });
});

describe('patchRowsAfterLock', () => {
  it('updates matching cardId and modifier only for that user', () => {
    const rows = [rowOf('a', { modifier: 0, locked: false }), rowOf('a', { modifier: 1, locked: false }), rowOf('b', { locked: false })];
    expect(patchRowsAfterLock(rows, 'USER:2', { userId: 'USER:1', locked: true, cards: [{ cardId: 'a', modifier: 0 }] })).toBeNull();
    const patched = patchRowsAfterLock(rows, 'USER:1', { userId: 'USER:1', locked: true, cards: [{ cardId: 'a', modifier: 0 }] });
    expect(patched?.map((row) => row.node.locked)).toEqual([true, false, false]);
    expect(rows[0]?.node.locked).toBe(false);
  });
});

describe('patchRowsAfterForge', () => {
  it('ignores another user and returns unchanged when nothing in the list changes', () => {
    const rows = [rowOf('a'), rowOf('b')];
    expect(
      patchRowsAfterForge(rows, splitFilters, forgeDiff({ userId: 'USER:2', removeUserCards: [{ cardId: 'a', modifier: 0 }] }), { hasNextPage: false })
    ).toEqual({
      status: 'unchanged',
    });
    expect(
      patchRowsAfterForge(
        rows,
        splitFilters,
        forgeDiff({ addUserCards: [nodeOf('f1', { rank: 'F' })], removeUserCards: [{ cardId: 'missing', modifier: 0 }] }),
        { hasNextPage: true }
      )
    ).toEqual({ status: 'unchanged' });
  });

  it('removes consumed stacks, updates partial stacks in place, and prepends matching additions on CREATED_AT DESC', () => {
    const rows = [rowOf('a', { quantity: 1 }), rowOf('b', { quantity: 3 }), rowOf('c', { quantity: 2 })];
    const outcome = patchRowsAfterForge(
      rows,
      splitFilters,
      forgeDiff({
        removeUserCards: [{ cardId: 'a', modifier: 0 }],
        updateUserCards: [{ cardId: 'b', modifier: 0, quantity: 1, locked: true }],
        addUserCards: [nodeOf('d', { rank: 'B' }), nodeOf('f1', { rank: 'F' }), nodeOf('anim', { rank: 'A', animated: true })],
      }),
      { hasNextPage: true }
    );
    expect(outcome.status).toBe('patched');
    if (outcome.status === 'patched') {
      expect(outcome.didChangeMembership).toBe(true);
      expect(idsOf(outcome.rows)).toEqual(['d:0', 'b:0', 'c:0']);
      expect(outcome.rows[1]?.node.quantity).toBe(1);
      expect(outcome.rows[1]?.node.locked).toBe(true);
    }
  });

  it('reports didChangeMembership false when only quantities or locks change in place', () => {
    const rows = [rowOf('a', { quantity: 3 }), rowOf('b', { quantity: 2 })];
    const outcome = patchRowsAfterForge(rows, splitFilters, forgeDiff({ updateUserCards: [{ cardId: 'a', modifier: 0, quantity: 2 }] }), { hasNextPage: true });
    expect(outcome.status).toBe('patched');
    if (outcome.status === 'patched') {
      expect(outcome.didChangeMembership).toBe(false);
      expect(outcome.rows[0]?.node.quantity).toBe(2);
    }
  });

  it('handles CREATED_AT ASC by skipping additions when more pages remain and appending when complete', () => {
    const ascFilters = { ...splitFilters, orderDirection: 'ASC' };
    const rows = [rowOf('a'), rowOf('b')];
    const partial = patchRowsAfterForge(rows, ascFilters, forgeDiff({ addUserCards: [nodeOf('d', { rank: 'C' })] }), { hasNextPage: true });
    expect(partial).toEqual({ status: 'unchanged' });

    const complete = patchRowsAfterForge(rows, ascFilters, forgeDiff({ addUserCards: [nodeOf('d', { rank: 'C' })] }), { hasNextPage: false });
    expect(complete.status).toBe('patched');
    if (complete.status === 'patched') expect(idsOf(complete.rows)).toEqual(['a:0', 'b:0', 'd:0']);
  });

  it('moves updated rows on UPDATED_AT DESC and evicts if an updated row is outside loaded rows', () => {
    const updatedDesc = { ...splitFilters, orderField: 'UPDATED_AT', orderDirection: 'DESC' };
    const rows = [rowOf('a', { quantity: 1 }), rowOf('b', { quantity: 3 })];
    const moved = patchRowsAfterForge(rows, updatedDesc, forgeDiff({ updateUserCards: [{ cardId: 'b', modifier: 0, quantity: 2 }] }), { hasNextPage: true });
    expect(moved.status).toBe('patched');
    if (moved.status === 'patched') {
      expect(moved.didChangeMembership).toBe(true);
      expect(idsOf(moved.rows)).toEqual(['b:0', 'a:0']);
    }

    const missing = patchRowsAfterForge(rows, updatedDesc, forgeDiff({ updateUserCards: [{ cardId: 'z', modifier: 0, quantity: 2 }] }), { hasNextPage: true });
    expect(missing).toEqual({ status: 'evict' });
  });

  it('evicts on unjudgeable color filter or non-time sort addition unless order-free', () => {
    const rows = [rowOf('a')];
    const addition = forgeDiff({ addUserCards: [nodeOf('d', { rank: 'B' })] });
    expect(patchRowsAfterForge(rows, { ...splitFilters, color: { include: ['RED'] } }, addition, { hasNextPage: false })).toEqual({ status: 'evict' });
    expect(patchRowsAfterForge(rows, { ...splitFilters, orderField: 'RANK' }, addition, { hasNextPage: false })).toEqual({ status: 'evict' });

    const orderFree = patchRowsAfterForge(rows, { ...splitFilters, orderField: 'RANK' }, addition, { hasNextPage: false, isOrderFree: true });
    expect(orderFree.status).toBe('patched');
    if (orderFree.status === 'patched') expect(idsOf(orderFree.rows)).toEqual(['d:0', 'a:0']);
  });

  it('evicts when quantity filter is active and updateUserCards is non-empty, or when quantity sort changes quantity', () => {
    const rows = [rowOf('a', { quantity: 2 })];
    const update = forgeDiff({ updateUserCards: [{ cardId: 'a', modifier: 0, quantity: 1 }] });
    expect(patchRowsAfterForge(rows, { ...splitFilters, quantity: { start: 2 } }, update, { hasNextPage: false })).toEqual({ status: 'evict' });
    expect(patchRowsAfterForge(rows, { ...splitFilters, orderField: 'QUANTITY' }, update, { hasNextPage: false })).toEqual({ status: 'evict' });
  });

  it('evicts when all loaded rows are removed and more pages exist, but returns empty patched list when complete', () => {
    const rows = [rowOf('a')];
    const removal = forgeDiff({ removeUserCards: [{ cardId: 'a', modifier: 0 }] });
    expect(patchRowsAfterForge(rows, splitFilters, removal, { hasNextPage: true })).toEqual({ status: 'evict' });
    expect(patchRowsAfterForge(rows, splitFilters, removal, { hasNextPage: false })).toEqual({
      status: 'patched',
      rows: [],
      didChangeMembership: true,
    });
  });

  it('keeps removal and addition distinct between whole card and shard modifiers and deduplicates re-added rows', () => {
    const rows = [rowOf('a', { modifier: 0 }), rowOf('a', { modifier: 1 })];
    const outcome = patchRowsAfterForge(
      rows,
      { userId: 'USER:1', modifier: { exclude: [] } },
      forgeDiff({
        removeUserCards: [{ cardId: 'a', modifier: 0 }],
        addUserCards: [nodeOf('a', { modifier: 1, rank: 'C' })],
      }),
      { hasNextPage: false }
    );
    expect(outcome.status).toBe('patched');
    if (outcome.status === 'patched') expect(idsOf(outcome.rows)).toEqual(['a:1']);
  });
});
