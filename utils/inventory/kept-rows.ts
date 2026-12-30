import type { Exchange, Operation, OperationResult } from '@urql/core';
import { map, pipe, tap } from 'wonka';

import { selectionKeyOf } from '../shared/selection-signal';
import { modifierOf, slugOf, type Row } from './list-crawl';
import { listScopeOf, listVariablesOf, type Variables } from './list-families';

export interface KeptRowsHost {
  readSelected: () => string[];
  publishCount: (count: number) => void;
  redrive: (operation: Operation) => void;
}

export interface KeptRows {
  exchange: Exchange;
  refresh: () => void;
}

interface ListAnswer {
  userCards: { edges: Row[] };
}

interface KeptState {
  host: KeptRowsHost;
  userId: unknown;
  latest: Operation | null;
  rowByKey: Map<string, Row>;
}

const keyOf = (row: Row): string => selectionKeyOf(slugOf(row), modifierOf(row.node.modifier) > 0);

function gridVariablesOf(operation: Operation): Variables | null {
  const variables = listVariablesOf(operation);
  return variables && listScopeOf(variables) === 'grid' ? variables : null;
}

const isListAnswer = (candidate: unknown): candidate is ListAnswer => Array.isArray((candidate as Partial<ListAnswer> | null | undefined)?.userCards?.edges);

function findMissing(state: KeptState, userId: unknown, edges: Row[]): Row[] {
  if (state.userId !== userId) state.rowByKey.clear();
  state.userId = userId;
  const listed = new Map(edges.map((row) => [keyOf(row), row]));
  const missing = state.host.readSelected().flatMap((key) => (listed.has(key) ? [] : (state.rowByKey.get(key) ?? [])));
  for (const row of missing) listed.set(keyOf(row), row);
  state.rowByKey = listed;
  return missing;
}

function withSelected(state: KeptState, listResult: OperationResult): OperationResult {
  const variables = gridVariablesOf(listResult.operation);
  const answer: unknown = listResult.data;
  if (!variables || !isListAnswer(answer)) return listResult;
  const { userCards } = answer;
  const missing = findMissing(state, variables.userId, userCards.edges);
  state.host.publishCount(missing.length);
  if (missing.length === 0) return listResult;
  return { ...listResult, data: { ...answer, userCards: { ...userCards, edges: [...userCards.edges, ...missing] } } };
}

export function createKeptRows(host: KeptRowsHost): KeptRows {
  const state: KeptState = { host, userId: null, latest: null, rowByKey: new Map() };
  const noteOperation = (operation: Operation): void => {
    if (operation.kind === 'query' && gridVariablesOf(operation)) state.latest = operation;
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
    refresh: () => {
      if (state.latest) host.redrive(state.latest);
    },
  };
}
