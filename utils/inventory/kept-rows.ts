import type { Exchange, Operation, OperationResult } from '@urql/core';
import { map, pipe, tap } from 'wonka';

import { selectionKeyOf } from '../shared/selection-signal';
import { modifierOf, slugOf, type Row } from './list-crawl';
import { listScopeOf, listVariablesOf, type Variables } from './list-families';

export interface KeptRowsHost {
  readSelected: () => string[];
  readServed: (operation: Operation) => Row[];
  publishCount: (count: number) => void;
  redrive: (operation: Operation) => void;
}

export interface KeptRows {
  exchange: Exchange;
  refresh: () => void;
  bring: (keys: readonly string[]) => void;
}

interface ListAnswer {
  userCards: { edges: Row[] };
}

interface KeptState {
  host: KeptRowsHost;
  userId: unknown;
  latest: Operation | null;
  wantedKeys: ReadonlySet<string>;
  rowByKey: Map<string, Row>;
}

const keyOf = (row: Row): string => selectionKeyOf(slugOf(row), modifierOf(row.node.modifier) > 0);

function gridVariablesOf(operation: Operation): Variables | null {
  const variables = listVariablesOf(operation);
  return variables && listScopeOf(variables) === 'grid' ? variables : null;
}

const isListAnswer = (candidate: unknown): candidate is ListAnswer => Array.isArray((candidate as Partial<ListAnswer> | null | undefined)?.userCards?.edges);

const NO_KEYS: ReadonlySet<string> = new Set();

function takeWanted(state: KeptState, operation: Operation): Row[] {
  const { wantedKeys, host } = state;
  if (wantedKeys.size === 0) return [];
  state.wantedKeys = NO_KEYS;
  return host.readServed(operation).filter((row) => wantedKeys.has(keyOf(row)));
}

function findMissing(state: KeptState, userId: unknown, edges: Row[], wanted: Row[]): Row[] {
  if (state.userId !== userId) state.rowByKey.clear();
  state.userId = userId;
  const listed = new Map(edges.map((row) => [keyOf(row), row]));
  const selected = state.host.readSelected().flatMap((key) => state.rowByKey.get(key) ?? []);
  const missing: Row[] = [];
  for (const row of [...selected, ...wanted]) {
    const key = keyOf(row);
    if (listed.has(key)) continue;
    listed.set(key, row);
    missing.push(row);
  }
  state.rowByKey = listed;
  return missing;
}

function withSelected(state: KeptState, listResult: OperationResult): OperationResult {
  const variables = gridVariablesOf(listResult.operation);
  const answer: unknown = listResult.data;
  if (!variables || !isListAnswer(answer)) return listResult;
  const { userCards } = answer;
  const missing = findMissing(state, variables.userId, userCards.edges, takeWanted(state, listResult.operation));
  state.host.publishCount(missing.length);
  if (missing.length === 0) return listResult;
  return { ...listResult, data: { ...answer, userCards: { ...userCards, edges: [...userCards.edges, ...missing] } } };
}

export function createKeptRows(host: KeptRowsHost): KeptRows {
  const state: KeptState = { host, userId: null, latest: null, wantedKeys: NO_KEYS, rowByKey: new Map() };
  const noteOperation = (operation: Operation): void => {
    if (operation.kind === 'query' && gridVariablesOf(operation)) state.latest = operation;
  };
  const refresh = (): void => {
    if (state.latest) host.redrive(state.latest);
  };
  return {
    exchange:
      ({ forward }) =>
      (operations$) =>
        pipe(
          operations$,
          tap(noteOperation),
          forward,
          map((listResult) => withSelected(state, listResult))
        ),
    refresh,
    bring: (keys) => {
      state.wantedKeys = new Set(keys);
      refresh();
    },
  };
}
