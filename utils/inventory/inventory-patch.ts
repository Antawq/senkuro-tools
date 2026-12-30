import type { OperationResult } from '@urql/core';

import { isEmptyFilter, matchesFilters, type ReceivedCard, type Variables } from './list-families';
import { modifierOf, type Row, type RowNode } from './price-crawl';

const DEFAULT_EDGE_TYPE = 'UserCardEdge';
const DEFAULT_NODE_TYPE = 'UserCard';
const CREATED_AT_FIELD = 'CREATED_AT';
const UPDATED_AT_FIELD = 'UPDATED_AT';
const QUANTITY_FIELD = 'QUANTITY';
const DESCENDING = 'DESC';
const ASCENDING = 'ASC';
const LOCK_OPERATION = 'bulkUpdateUserCardLock';
const FORGE_OPERATION = 'forgeCards';

export interface ForgedUpdate {
  cardId?: unknown;
  modifier?: unknown;
  quantity?: unknown;
  shard?: unknown;
  locked?: unknown;
}

export interface ForgedRemoval {
  cardId?: unknown;
  modifier?: unknown;
}

export interface ForgedInventory {
  userId: string;
  addUserCards: RowNode[];
  updateUserCards: ForgedUpdate[];
  removeUserCards: ForgedRemoval[];
}

export interface LockChange {
  userId: string;
  locked: boolean;
  cards: { cardId?: unknown; modifier?: unknown }[];
}

export type PatchOutcome = { status: 'unchanged' } | { status: 'evict' } | { status: 'patched'; rows: Row[]; didChangeMembership: boolean };

export interface ForgePatchOptions {
  hasNextPage: boolean;
  isOrderFree?: boolean;
}

interface UpdateStep {
  status: 'ok' | 'evict';
  rows: Row[];
  didChange: boolean;
  didMove: boolean;
}

interface AdditionStep {
  status: 'ok' | 'evict';
  rows: Row[];
}

export const cardKeyOf = (cardId: unknown, modifier: unknown): string | null =>
  typeof cardId === 'string' && cardId !== '' ? `${cardId}:${modifierOf(modifier)}` : null;

export const rowKeyOf = (row: Row): string | null => cardKeyOf(row.node.card?.id, row.node.modifier);

const isRecord = (candidate: unknown): candidate is Record<string, unknown> => typeof candidate === 'object' && candidate !== null && !Array.isArray(candidate);

export function isForgeSuccess(mutationResult: OperationResult): boolean {
  if (mutationResult.error || !isRecord(mutationResult.data)) return false;
  return Boolean(mutationResult.data[FORGE_OPERATION]);
}

export function readForgeChange(mutationResult: OperationResult): ForgedInventory | null {
  if (!isForgeSuccess(mutationResult)) return null;
  const forged = (mutationResult.data as Record<string, unknown>)[FORGE_OPERATION];
  if (!isRecord(forged) || typeof forged.userId !== 'string' || forged.userId === '') return null;
  const hasArrays = Array.isArray(forged.addUserCards) || Array.isArray(forged.updateUserCards) || Array.isArray(forged.removeUserCards);
  if (!hasArrays) return null;
  return {
    userId: forged.userId,
    addUserCards: Array.isArray(forged.addUserCards) ? (forged.addUserCards as RowNode[]) : [],
    updateUserCards: Array.isArray(forged.updateUserCards) ? (forged.updateUserCards as ForgedUpdate[]) : [],
    removeUserCards: Array.isArray(forged.removeUserCards) ? (forged.removeUserCards as ForgedRemoval[]) : [],
  };
}

export function readLockChange(mutationResult: OperationResult): LockChange | null {
  if (mutationResult.error || !isRecord(mutationResult.data)) return null;
  const answer = mutationResult.data[LOCK_OPERATION];
  if (!isRecord(answer) || answer.success !== true) return null;
  const variables = mutationResult.operation.variables as { input?: unknown } | undefined;
  const input = variables?.input;
  if (!isRecord(input) || typeof input.userId !== 'string' || typeof input.locked !== 'boolean' || !Array.isArray(input.cards)) return null;
  return {
    userId: input.userId,
    locked: input.locked,
    cards: input.cards as { cardId?: unknown; modifier?: unknown }[],
  };
}

export function patchRowsAfterLock(rows: readonly Row[], userId: unknown, lock: LockChange): Row[] | null {
  if (lock.userId !== userId) return null;
  const targetKeys = new Set(lock.cards.map((card) => cardKeyOf(card.cardId, card.modifier)).filter((key): key is string => key !== null));
  if (targetKeys.size === 0) return null;
  let didPatch = false;
  const patched = rows.map((row) => {
    const key = rowKeyOf(row);
    if (key === null || !targetKeys.has(key)) return row;
    didPatch = true;
    return { ...row, node: { ...row.node, locked: lock.locked } };
  });
  return didPatch ? patched : null;
}

function applyRemovals(rows: readonly Row[], removals: readonly ForgedRemoval[]): { rows: Row[]; didRemove: boolean } {
  if (removals.length === 0) return { rows: [...rows], didRemove: false };
  const removedKeys = new Set(removals.map((removal) => cardKeyOf(removal.cardId, removal.modifier)).filter((key): key is string => key !== null));
  if (removedKeys.size === 0) return { rows: [...rows], didRemove: false };
  const kept = rows.filter((row) => {
    const key = rowKeyOf(row);
    return key === null || !removedKeys.has(key);
  });
  return { rows: kept, didRemove: kept.length !== rows.length };
}

function cloneUpdatedRow(row: Row, update: ForgedUpdate): Row {
  const nextNode: RowNode = { ...row.node };
  if (typeof update.quantity === 'number') nextNode.quantity = update.quantity;
  if (typeof update.locked === 'boolean') nextNode.locked = update.locked;
  if (typeof update.shard === 'boolean') nextNode.shard = update.shard;
  return { ...row, node: nextNode };
}

function applyUpdates(
  rows: readonly Row[],
  updates: readonly ForgedUpdate[],
  orderField: string,
  orderDirection: 'ASC' | 'DESC',
  { hasNextPage, isOrderFree = false }: ForgePatchOptions
): UpdateStep {
  if (updates.length === 0) return { status: 'ok', rows: [...rows], didChange: false, didMove: false };
  const nextRows = [...rows];
  const movedKeys = new Set<string>();
  let didChange = false;
  for (const update of updates) {
    const key = cardKeyOf(update.cardId, update.modifier);
    if (key === null) continue;
    const foundIndex = nextRows.findIndex((row) => rowKeyOf(row) === key);
    if (foundIndex < 0) {
      if (!isOrderFree && (orderField === QUANTITY_FIELD || orderField === UPDATED_AT_FIELD)) {
        return { status: 'evict', rows: nextRows, didChange: false, didMove: false };
      }
      continue;
    }
    const existing = nextRows[foundIndex]!;
    const didQuantityChange = typeof update.quantity === 'number' && update.quantity !== existing.node.quantity;
    if (!isOrderFree && orderField === QUANTITY_FIELD && didQuantityChange) {
      return { status: 'evict', rows: nextRows, didChange: false, didMove: false };
    }
    nextRows[foundIndex] = cloneUpdatedRow(existing, update);
    didChange = true;
    if (!isOrderFree && orderField === UPDATED_AT_FIELD) {
      if (orderDirection === ASCENDING && hasNextPage) return { status: 'evict', rows: nextRows, didChange: false, didMove: false };
      movedKeys.add(key);
    }
  }
  if (movedKeys.size === 0) return { status: 'ok', rows: nextRows, didChange, didMove: false };
  const moved = nextRows.filter((row) => {
    const key = rowKeyOf(row);
    return key !== null && movedKeys.has(key);
  });
  const stayed = nextRows.filter((row) => {
    const key = rowKeyOf(row);
    return key === null || !movedKeys.has(key);
  });
  const reordered = orderDirection === DESCENDING ? [...moved, ...stayed] : [...stayed, ...moved];
  return { status: 'ok', rows: reordered, didChange: true, didMove: true };
}

function toAddedRow(addition: RowNode): Row {
  return {
    __typename: DEFAULT_EDGE_TYPE,
    node: { __typename: DEFAULT_NODE_TYPE, ...addition },
  };
}

function collectAdditions(
  filters: Variables,
  additions: readonly RowNode[],
  orderField: string,
  orderDirection: 'ASC' | 'DESC',
  { hasNextPage, isOrderFree = false }: ForgePatchOptions
): AdditionStep {
  const added: Row[] = [];
  const seen = new Set<string>();
  const isTimeSort = orderField === CREATED_AT_FIELD || orderField === UPDATED_AT_FIELD;
  for (const addition of additions) {
    const verdict = matchesFilters(filters, addition as ReceivedCard);
    if (verdict === 'exclude') continue;
    if (verdict === 'unknown') return { status: 'evict', rows: [] };
    const key = cardKeyOf(addition.card?.id, addition.modifier);
    if (key === null) return { status: 'evict', rows: [] };
    if (!isOrderFree && !isTimeSort) return { status: 'evict', rows: [] };
    if (!isOrderFree && orderDirection === ASCENDING && hasNextPage) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    added.push(toAddedRow(addition));
  }
  return { status: 'ok', rows: added };
}

function mergeAdditions(rows: readonly Row[], additions: readonly Row[], shouldPrepend: boolean): Row[] {
  const addedKeys = new Set(additions.map(rowKeyOf).filter((key): key is string => key !== null));
  const remaining = rows.filter((row) => {
    const key = rowKeyOf(row);
    return key === null || !addedKeys.has(key);
  });
  return shouldPrepend ? [...additions, ...remaining] : [...remaining, ...additions];
}

export function patchRowsAfterForge(rows: readonly Row[], filters: Variables, forged: ForgedInventory, options: ForgePatchOptions): PatchOutcome {
  if (filters.userId !== forged.userId) return { status: 'unchanged' };
  if (forged.updateUserCards.length > 0 && !isEmptyFilter(filters.quantity)) return { status: 'evict' };
  const orderField = typeof filters.orderField === 'string' ? filters.orderField : CREATED_AT_FIELD;
  const orderDirection = filters.orderDirection === ASCENDING ? ASCENDING : DESCENDING;
  const removed = applyRemovals(rows, forged.removeUserCards);
  const updated = applyUpdates(removed.rows, forged.updateUserCards, orderField, orderDirection, options);
  if (updated.status === 'evict') return { status: 'evict' };
  const collected = collectAdditions(filters, forged.addUserCards, orderField, orderDirection, options);
  if (collected.status === 'evict') return { status: 'evict' };
  const shouldPrepend = options.isOrderFree === true || orderDirection === DESCENDING;
  const nextRows = collected.rows.length > 0 ? mergeAdditions(updated.rows, collected.rows, shouldPrepend) : updated.rows;
  if (nextRows.length === 0 && options.hasNextPage) return { status: 'evict' };
  const didChangeMembership = removed.didRemove || updated.didMove || collected.rows.length > 0;
  if (!didChangeMembership && !updated.didChange) return { status: 'unchanged' };
  return { status: 'patched', rows: nextRows, didChangeMembership };
}
