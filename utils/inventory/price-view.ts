import { getOperationName, makeOperation, type Operation, type OperationResult } from '@urql/core';

import type { ListScope } from '../shared/list-scope';
import type { PriceOrder, PriceRows, PriceState, ViewSort } from '../shared/price-signal';
import { isForgeSuccess, patchRowsAfterForge, patchRowsAfterLock, readForgeChange, readLockChange } from './inventory-patch';
import { listScopeOf, type Variables } from './list-families';
import { DEFAULT_CONNECTION_TYPE, DEFAULT_PAGE_INFO_TYPE, namesOf, slugOf, type CrawledList, type Row } from './price-crawl';
import { createPrivateCursor, hasPrivateCursor, readCursor, realVariablesOf, variableNamesOf, viewKeyOf } from './price-private';

const LOCK_MUTATION = 'bulkUpdateUserCardLock';
const FORGE_MUTATION = 'forgeCards';
const ACCEPTING_MUTATIONS = ['acceptCardTrade', 'acceptCardOffer'];
const REBUILDING_MUTATIONS = ['restoreForge', 'openCardPack', 'bulkChooseCardPackOpen', 'claimCardDrop'];
const FLAGGED_MUTATIONS = [...ACCEPTING_MUTATIONS, LOCK_MUTATION];

export interface ViewList extends CrawledList {
  pageSize: number;
}

export interface ViewHost {
  isReady: () => boolean;
  crawl: (operation: Operation, report: (loaded: number, total: number | null) => void, signal: AbortSignal) => Promise<ViewList | null>;
  redrive: (operation: Operation) => void;
  publishState: (state: PriceState) => void;
  publishRows: (rows: PriceRows) => void;
  debug: (...details: unknown[]) => void;
}

export interface PageAnswer {
  userCards: {
    __typename: string;
    edges: Row[];
    pageInfo: { __typename: string; hasNextPage: boolean; endCursor: string | null };
  };
}

export interface PriceView {
  watch: (operation: Operation) => void;
  answer: (operation: Operation) => PageAnswer | null;
  forwarded: (operation: Operation) => Operation;
  start: (sort: ViewSort) => void;
  stop: () => void;
  restart: () => void;
  receiveOrder: (order: PriceOrder) => void;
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

interface View {
  id: number;
  key: string;
  names: string;
  userId: unknown;
  crawled: Variables;
  phase: 'crawling' | 'sorting' | 'ready';
  rows: Row[];
  pageSize: number;
  connectionType: string;
  pageInfoType: string;
  orders: Orders | null;
  revision: number;
  version: number;
  controller: AbortController;
}

type ServedView = View & { orders: Orders };

const UNAVAILABLE: PriceState = { name: 'unavailable', loaded: 0, total: null };
const FAILED: PriceState = { name: 'failed', loaded: 0, total: null };

const variablesOf = (operation: Operation): Variables => operation.variables ?? {};

const withVariables = (operation: Operation, variables: Variables): Operation => makeOperation(operation.kind, { ...operation, variables }, operation.context);

function isSelection(order: number[], size: number): boolean {
  const seen = new Set<number>();
  return order.every((index) => {
    const isNew = Number.isInteger(index) && index >= 0 && index < size && !seen.has(index);
    seen.add(index);
    return isNew;
  });
}

const directionOf = (variables: Variables): 'ASC' | 'DESC' => (variables.orderDirection === 'ASC' ? 'ASC' : 'DESC');

function isSuccessful(mutationResult: OperationResult, name: string): boolean {
  const answer = mutationResult.data as Record<string, unknown> | null | undefined;
  if (mutationResult.error || !answer) return false;
  const mutationAnswer = answer[name] as { success?: unknown } | null | undefined;
  return FLAGGED_MUTATIONS.includes(name) ? mutationAnswer?.success === true : Boolean(mutationAnswer);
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
}

const describeRows = ({ id, rows }: View): PriceRows => ({ viewId: id, slugs: rows.map(slugOf), names: rows.map(namesOf) });

const isServing = (state: ViewState): boolean => state.isOn && state.view?.phase === 'ready';

function fail(state: ViewState, failed: View, priceState: PriceState): void {
  if (state.view !== failed) return;
  state.view = null;
  state.host.publishState(priceState);
}

function arrive(state: ViewState, arrived: View, list: ViewList | null): void {
  if (state.view !== arrived) return;
  if (!list) return fail(state, arrived, UNAVAILABLE);
  arrived.rows = list.rows;
  arrived.pageSize = list.pageSize;
  arrived.connectionType = list.connectionType;
  arrived.pageInfoType = list.pageInfoType;
  arrived.phase = 'sorting';
  state.host.debug('price view rows', { viewId: arrived.id, rows: list.rows.length });
  state.host.publishRows(describeRows(arrived));
}

function createView(id: number, variables: Variables, crawled: Variables, sort: ViewSort): View {
  return {
    id,
    key: viewKeyOf(variables, sort),
    names: variableNamesOf(variables),
    userId: variables.userId,
    crawled,
    phase: 'crawling',
    rows: [],
    pageSize: 0,
    connectionType: DEFAULT_CONNECTION_TYPE,
    pageInfoType: DEFAULT_PAGE_INFO_TYPE,
    orders: null,
    revision: 0,
    version: 0,
    controller: new AbortController(),
  };
}

function begin(state: ViewState, operation: Operation, crawled: Variables = variablesOf(operation)): void {
  const { host } = state;
  state.view?.controller.abort();
  state.counters.lastId += 1;
  const started = createView(state.counters.lastId, variablesOf(operation), crawled, state.sort);
  state.view = started;
  state.current = operation;
  host.debug('price view begins', { viewId: started.id });
  host.publishState({ name: 'loading', loaded: 0, total: null });
  const report = (loaded: number, total: number | null): void => {
    if (state.view === started) host.publishState({ name: 'loading', loaded, total });
  };
  host.crawl(withVariables(operation, crawled), report, started.controller.signal).then(
    (list) => arrive(state, started, list),
    () => fail(state, started, FAILED)
  );
}

function invalidate(state: ViewState): void {
  if (!state.isOn || !state.view || !state.current) return;
  const operation = state.current;
  const wasServing = isServing(state);
  state.host.debug('price view invalidated');
  begin(state, operation, state.view.crawled);
  if (wasServing) state.host.redrive(operation);
}

const canFollowOtherUsers = (scope: ListScope): boolean => scope === 'picker';

function followList(state: ViewState, operation: Operation, variables: Variables): void {
  const view = state.view;
  if (!state.isOn || !view) return;
  if (viewKeyOf(variables, state.sort) === view.key) state.current = operation;
  else if (variableNamesOf(variables) === view.names && (canFollowOtherUsers(state.scope) || variables.userId === view.userId)) begin(state, operation);
}

const isOwnList = (state: ViewState, variables: Variables): boolean => listScopeOf(variables) === state.scope;

function watchList(state: ViewState, operation: Operation): void {
  const variables = variablesOf(operation);
  if (!isOwnList(state, variables)) return;
  state.latest = operation;
  followList(state, operation, variables);
}

function servedViewOf(state: ViewState, variables: Variables): ServedView | null {
  const view = state.view;
  if (!isServing(state) || !view?.orders || !isOwnList(state, variables) || viewKeyOf(variables, state.sort) !== view.key) return null;
  return view as ServedView;
}

function answerList(state: ViewState, operation: Operation): PageAnswer | null {
  const variables = variablesOf(operation);
  const served = servedViewOf(state, variables);
  if (!served) return null;
  const cursor = readCursor(variables.after);
  const offset = cursor?.version === served.version ? cursor.offset : 0;
  const order = directionOf(variables) === 'ASC' ? served.orders.ascending : served.orders.descending;
  const end = Math.min(order.length, offset + served.pageSize);
  const hasNextPage = end < order.length;
  return {
    userCards: {
      __typename: served.connectionType,
      edges: order.slice(0, end).flatMap((index) => served.rows[index] ?? []),
      pageInfo: { __typename: served.pageInfoType, hasNextPage, endCursor: hasNextPage ? createPrivateCursor(served.version, end) : null },
    },
  };
}

function forwardedList(state: ViewState, operation: Operation): Operation {
  const variables = variablesOf(operation);
  return isOwnList(state, variables) && hasPrivateCursor(variables.after) ? withVariables(operation, realVariablesOf(variables)) : operation;
}

function changeSort(state: ViewState, sort: ViewSort): void {
  const { view, current } = state;
  if (state.sort === sort) return;
  state.sort = sort;
  if (!view || !current) return;
  state.host.debug('price view sort', { viewId: view.id, sort });
  if (sort === 'price' || directionOf(view.crawled) === directionOf(variablesOf(current))) {
    view.key = viewKeyOf(variablesOf(current), sort);
    return;
  }
  const wasServing = isServing(state);
  begin(state, current);
  if (wasServing) state.host.redrive(current);
}

function startView(state: ViewState, sort: ViewSort): void {
  if (state.isOn) return changeSort(state, sort);
  state.isOn = true;
  state.sort = sort;
  const isReady = state.host.isReady();
  state.host.debug('price view start', { isReady, hasList: state.latest !== null });
  if (!isReady || !state.latest) return state.host.publishState(UNAVAILABLE);
  begin(state, state.latest);
}

function stopView(state: ViewState): void {
  const operation = state.current;
  const wasServing = isServing(state);
  state.isOn = false;
  state.view?.controller.abort();
  state.view = null;
  state.current = null;
  state.host.debug('price view stops');
  if (wasServing && operation) state.host.redrive(operation);
}

const acceptsOrder = (view: View | null, order: PriceOrder): view is View =>
  view !== null &&
  view.id === order.viewId &&
  view.phase !== 'crawling' &&
  order.revision > view.revision &&
  isSelection(order.descending, view.rows.length) &&
  isSelection(order.ascending, view.rows.length);

function receiveOrder(state: ViewState, order: PriceOrder): void {
  const view = state.view;
  if (!acceptsOrder(view, order)) return;
  view.orders = { descending: order.descending, ascending: order.ascending };
  view.revision = order.revision;
  state.counters.lastVersion += 1;
  view.version = state.counters.lastVersion;
  view.phase = 'ready';
  state.host.debug('price view ready', { viewId: view.id, version: view.version });
  state.host.publishState({ name: 'ready', loaded: view.rows.length, total: view.rows.length });
  if (state.current) state.host.redrive(state.current);
}

function handleLockMutation(state: ViewState, view: View, mutationResult: OperationResult): void {
  if (view.phase === 'crawling') return invalidate(state);
  const lock = readLockChange(mutationResult);
  const patched = lock ? patchRowsAfterLock(view.rows, view.userId, lock) : null;
  if (!patched) return;
  view.rows = patched;
  if (isServing(state) && state.current) state.host.redrive(state.current);
}

function handleForgeMutation(state: ViewState, view: View, mutationResult: OperationResult): void {
  if (!isForgeSuccess(mutationResult)) return;
  const forged = readForgeChange(mutationResult);
  if (forged && forged.userId !== view.userId) return;
  if (view.phase === 'crawling' || !forged) return invalidate(state);
  const patchOutcome = patchRowsAfterForge(view.rows, view.crawled, forged, { hasNextPage: false, isOrderFree: state.sort === 'price' });
  if (patchOutcome.status === 'unchanged') return;
  if (patchOutcome.status === 'evict') return invalidate(state);
  view.rows = patchOutcome.rows;
  if (!patchOutcome.didChangeMembership) {
    if (isServing(state) && state.current) state.host.redrive(state.current);
    return;
  }
  if (view.rows.length === 0) return fail(state, view, FAILED);
  state.counters.lastId += 1;
  view.id = state.counters.lastId;
  view.revision = 0;
  view.orders = null;
  view.phase = 'sorting';
  state.host.debug('price view patched after forge', { viewId: view.id, rows: view.rows.length });
  state.host.publishRows(describeRows(view));
}

function handleViewMutation(state: ViewState, mutationResult: OperationResult): void {
  const name = getOperationName(mutationResult.operation.query);
  const view = state.view;
  if (!state.isOn || !view || !name) return;
  if (name === FORGE_MUTATION) return handleForgeMutation(state, view, mutationResult);
  if (!isSuccessful(mutationResult, name)) return;
  if (name === LOCK_MUTATION) handleLockMutation(state, view, mutationResult);
  else if (ACCEPTING_MUTATIONS.includes(name) || REBUILDING_MUTATIONS.includes(name)) invalidate(state);
}

export function createPriceView(host: ViewHost, { scope, counters }: ViewOptions): PriceView {
  const state: ViewState = { host, scope, counters, isOn: false, sort: 'price', latest: null, current: null, view: null };
  return {
    watch: (operation) => watchList(state, operation),
    answer: (operation) => answerList(state, operation),
    forwarded: (operation) => forwardedList(state, operation),
    start: (sort) => startView(state, sort),
    stop: () => stopView(state),
    restart: () => invalidate(state),
    receiveOrder: (order) => receiveOrder(state, order),
    handleMutation: (result) => handleViewMutation(state, result),
  };
}
