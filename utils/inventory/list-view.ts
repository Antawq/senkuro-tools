import { getOperationName, makeOperation, type Operation, type OperationResult } from '@urql/core';

import type { ListScope } from '../shared/list-scope';
import type { ListOrder, ListRows, ListState, RowFacts, ViewSort } from '../shared/list-signal';
import { isForgeSuccess, patchRowsAfterForge, patchRowsAfterLock, readForgeChange, readLockChange } from './inventory-patch';
import { cardIdOf, namesOf, rankOf, shownNameOf, slugOf, type ListPart, type Row } from './list-crawl';
import { listScopeOf, type Variables } from './list-families';
import { createPrivateCursor, hasPrivateCursor, readCursor, realVariablesOf, variableNamesOf, viewKeyOf } from './view-cursor';

const LOCK_MUTATION = 'bulkUpdateUserCardLock';
const FORGE_MUTATION = 'forgeCards';
const ACCEPTING_MUTATIONS = ['acceptCardTrade', 'acceptCardOffer'];
const REBUILDING_MUTATIONS = ['restoreForge', 'openCardPack', 'bulkChooseCardPackOpen', 'claimCardDrop'];
const FLAGGED_MUTATIONS = [...ACCEPTING_MUTATIONS, LOCK_MUTATION];
const SHARD_MODIFIER = 1;

export interface ViewPart extends ListPart {
  pageSize: number;
}

export interface ViewHost {
  isReady: () => boolean;
  crawl: (operation: Operation, take: (part: ViewPart) => void, signal: AbortSignal) => Promise<boolean>;
  redrive: (operation: Operation) => void;
  publishState: (state: ListState) => void;
  publishRows: (rows: ListRows) => void;
  debug: (...details: unknown[]) => void;
}

export interface PageAnswer {
  userCards: {
    __typename: string;
    edges: Row[];
    pageInfo: { __typename: string; hasNextPage: boolean; endCursor: string | null };
  };
}

export interface ListView {
  watch: (operation: Operation) => void;
  answer: (operation: Operation) => PageAnswer | null;
  readServed: (operation: Operation) => Row[];
  forwarded: (operation: Operation) => Operation;
  start: (sort: ViewSort) => void;
  stop: () => void;
  restart: () => void;
  receiveOrder: (order: ListOrder) => void;
  handleMutation: (result: OperationResult) => void;
}

export interface ViewCounters {
  lastId: number;
  lastVersion: number;
}

export interface ViewOptions {
  scope: ListScope;
  counters: ViewCounters;
}

export const createViewCounters = (): ViewCounters => ({ lastId: 0, lastVersion: 0 });

interface Orders {
  descending: number[];
  ascending: number[];
}

type PageShape = Pick<ViewPart, 'pageSize' | 'connectionType' | 'pageInfoType'>;

interface View {
  id: number;
  key: string;
  names: string;
  variables: Variables;
  head: Row[];
  tail: Row[];
  isWhole: boolean;
  shape: PageShape | null;
  orders: Orders | null;
  revision: number;
  version: number;
  controller: AbortController;
}

interface ServedView extends View {
  shape: PageShape;
  orders: Orders;
}

interface ViewState {
  host: ViewHost;
  scope: ListScope;
  counters: ViewCounters;
  isOn: boolean;
  sort: ViewSort;
  latest: Operation | null;
  current: Operation | null;
  view: View | null;
  served: ServedView | null;
}

const UNAVAILABLE: ListState = { name: 'unavailable', loaded: 0, total: null };
const FAILED: ListState = { name: 'failed', loaded: 0, total: null };

const variablesOf = (operation: Operation): Variables => operation.variables ?? {};

const withVariables = (operation: Operation, variables: Variables): Operation => makeOperation(operation.kind, { ...operation, variables }, operation.context);

const newestFirst = (variables: Variables): Variables => ({ ...variables, orderDirection: 'DESC' });

const rowAt = ({ head, tail }: View, index: number): Row | undefined => (index >= 0 ? head[index] : tail[-index - 1]);

const isSelection = (view: View, order: number[]): boolean => new Set(order).size === order.length && order.every((index) => rowAt(view, index) !== undefined);

const wholeRows = ({ head, tail }: View): Row[] => [...head, ...[...tail].reverse()];

const factsOf = (row: Row): RowFacts => ({
  slug: slugOf(row),
  cardId: cardIdOf(row),
  rank: rankOf(row),
  name: shownNameOf(row),
  names: namesOf(row),
  isShard: row.node.modifier === SHARD_MODIFIER,
  isLocked: row.node.locked === true,
});

function isSuccessful(mutationResult: OperationResult, name: string): boolean {
  const answer = mutationResult.data as Record<string, unknown> | null | undefined;
  if (mutationResult.error || !answer) return false;
  const mutationAnswer = answer[name] as { success?: unknown } | null | undefined;
  return FLAGGED_MUTATIONS.includes(name) ? mutationAnswer?.success === true : Boolean(mutationAnswer);
}

function createView(counters: ViewCounters, variables: Variables): View {
  counters.lastId += 1;
  return {
    id: counters.lastId,
    key: viewKeyOf(variables),
    names: variableNamesOf(variables),
    variables: newestFirst(variables),
    head: [],
    tail: [],
    isWhole: false,
    shape: null,
    orders: null,
    revision: 0,
    version: 0,
    controller: new AbortController(),
  };
}

function handOver({ host }: ViewState, view: View, head: Row[], tail: Row[]): void {
  host.publishRows({ viewId: view.id, head: head.map(factsOf), tail: tail.map(factsOf), isWhole: view.isWhole });
}

function fail(state: ViewState, failed: View, listState: ListState): void {
  if (state.view !== failed) return;
  state.view = null;
  state.host.publishState(listState);
}

function takePart(state: ViewState, view: View, { head, tail, isWhole, loaded, total, ...shape }: ViewPart): void {
  if (state.view !== view) return;
  view.head = view.head.concat(head);
  view.tail = view.tail.concat(tail);
  view.isWhole = isWhole;
  view.shape = shape;
  state.host.publishState({ name: 'loading', loaded, total });
  handOver(state, view, head, tail);
}

function begin(state: ViewState, operation: Operation): void {
  const { host } = state;
  state.view?.controller.abort();
  const view = createView(state.counters, variablesOf(operation));
  state.view = view;
  state.current = operation;
  if (state.served?.key !== view.key) state.served = null;
  host.debug('list view begins', { viewId: view.id });
  host.publishState({ name: 'loading', loaded: 0, total: null });
  host
    .crawl(withVariables(operation, view.variables), (part) => takePart(state, view, part), view.controller.signal)
    .then(
      (canRead) => {
        if (!canRead) fail(state, view, UNAVAILABLE);
      },
      () => fail(state, view, FAILED)
    );
}

function readAgain(state: ViewState): void {
  if (!state.isOn || !state.view || !state.current) return;
  state.host.debug('list view reads again');
  begin(state, state.current);
}

const canFollowOtherUsers = (scope: ListScope): boolean => scope === 'picker';

function followList(state: ViewState, operation: Operation, variables: Variables): void {
  const { view } = state;
  if (!state.isOn || !view) return;
  if (viewKeyOf(variables) === view.key) state.current = operation;
  else if (variableNamesOf(variables) === view.names && (canFollowOtherUsers(state.scope) || variables.userId === view.variables.userId))
    begin(state, operation);
}

const isOwnList = (state: ViewState, variables: Variables): boolean => listScopeOf(variables) === state.scope;

function watchList(state: ViewState, operation: Operation): void {
  const variables = variablesOf(operation);
  if (!isOwnList(state, variables)) return;
  state.latest = operation;
  followList(state, operation, variables);
}

function findServed(state: ViewState, variables: Variables): { served: ServedView; order: number[] } | null {
  const { served } = state;
  if (!served || !isOwnList(state, variables) || viewKeyOf(variables) !== served.key) return null;
  return { served, order: variables.orderDirection === 'ASC' ? served.orders.ascending : served.orders.descending };
}

function readServedRows(state: ViewState, operation: Operation): Row[] {
  const found = findServed(state, variablesOf(operation));
  return found ? found.order.flatMap((index) => rowAt(found.served, index) ?? []) : [];
}

function answerList(state: ViewState, operation: Operation): PageAnswer | null {
  const variables = variablesOf(operation);
  const found = findServed(state, variables);
  if (!found) return null;
  const { served, order } = found;
  const { shape, version } = served;
  const cursor = readCursor(variables.after);
  const offset = cursor?.version === version ? cursor.offset : 0;
  const end = Math.min(order.length, offset + shape.pageSize);
  const hasNextPage = end < order.length;
  return {
    userCards: {
      __typename: shape.connectionType,
      edges: order.slice(0, end).flatMap((index) => rowAt(served, index) ?? []),
      pageInfo: { __typename: shape.pageInfoType, hasNextPage, endCursor: hasNextPage ? createPrivateCursor(version, end) : null },
    },
  };
}

function forwardedList(state: ViewState, operation: Operation): Operation {
  const variables = variablesOf(operation);
  return isOwnList(state, variables) && hasPrivateCursor(variables.after) ? withVariables(operation, realVariablesOf(variables)) : operation;
}

function startView(state: ViewState, sort: ViewSort): void {
  state.sort = sort;
  if (state.isOn) return;
  state.isOn = true;
  const isReady = state.host.isReady();
  state.host.debug('list view start', { isReady, hasList: state.latest !== null });
  if (!isReady || !state.latest) return state.host.publishState(UNAVAILABLE);
  begin(state, state.latest);
}

function stopView(state: ViewState): void {
  const operation = state.current;
  const wasServing = state.served !== null;
  state.isOn = false;
  state.view?.controller.abort();
  state.view = null;
  state.served = null;
  state.current = null;
  state.host.debug('list view stops');
  if (wasServing && operation) state.host.redrive(operation);
}

function acceptsOrder(view: View | null, order: ListOrder): view is View & { shape: PageShape } {
  if (view === null || view.shape === null || view.id !== order.viewId || order.revision <= view.revision) return false;
  return isSelection(view, order.descending) && isSelection(view, order.ascending);
}

const keepsOlderRows = ({ view, served }: ViewState): boolean => served !== null && served !== view && view?.isWhole === false;

function receiveOrder(state: ViewState, order: ListOrder): void {
  const { view, counters } = state;
  if (!acceptsOrder(view, order) || keepsOlderRows(state)) return;
  const { descending, ascending, revision, isContinued } = order;
  const version = isContinued && state.served ? state.served.version : (counters.lastVersion += 1);
  state.served = Object.assign(view, { orders: { descending, ascending }, revision, version });
  state.host.debug('list view serves', { viewId: view.id, version, shown: descending.length });
  if (state.current) state.host.redrive(state.current);
}

function replaceRows(state: ViewState, { variables, shape }: View, rows: Row[]): void {
  const renewed = { ...createView(state.counters, variables), head: rows, isWhole: true, shape };
  state.view = renewed;
  handOver(state, renewed, rows, []);
}

function handleLockMutation(state: ViewState, view: View, mutationResult: OperationResult): void {
  if (!view.isWhole) return readAgain(state);
  const lock = readLockChange(mutationResult);
  const patched = lock ? patchRowsAfterLock(wholeRows(view), view.variables.userId, lock) : null;
  if (patched) replaceRows(state, view, patched);
}

function handleForgeMutation(state: ViewState, view: View, mutationResult: OperationResult): void {
  if (!isForgeSuccess(mutationResult)) return;
  const forged = readForgeChange(mutationResult);
  if (forged && forged.userId !== view.variables.userId) return;
  if (!view.isWhole || !forged) return readAgain(state);
  const patchOutcome = patchRowsAfterForge(wholeRows(view), view.variables, forged, { hasNextPage: false, isOrderFree: state.sort === 'price' });
  if (patchOutcome.status === 'evict') return readAgain(state);
  if (patchOutcome.status === 'patched') replaceRows(state, view, patchOutcome.rows);
}

function handleViewMutation(state: ViewState, mutationResult: OperationResult): void {
  const name = getOperationName(mutationResult.operation.query);
  const { view } = state;
  if (!state.isOn || !view || !name) return;
  if (name === FORGE_MUTATION) return handleForgeMutation(state, view, mutationResult);
  if (!isSuccessful(mutationResult, name)) return;
  if (name === LOCK_MUTATION) handleLockMutation(state, view, mutationResult);
  else if (ACCEPTING_MUTATIONS.includes(name) || REBUILDING_MUTATIONS.includes(name)) readAgain(state);
}

export function createListView(host: ViewHost, { scope, counters }: ViewOptions): ListView {
  const state: ViewState = { host, scope, counters, isOn: false, sort: 'price', latest: null, current: null, view: null, served: null };
  return {
    watch: (operation) => watchList(state, operation),
    answer: (operation) => answerList(state, operation),
    readServed: (operation) => readServedRows(state, operation),
    forwarded: (operation) => forwardedList(state, operation),
    start: (sort) => startView(state, sort),
    stop: () => stopView(state),
    restart: () => readAgain(state),
    receiveOrder: (order) => receiveOrder(state, order),
    handleMutation: (result) => handleViewMutation(state, result),
  };
}
