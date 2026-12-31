import { makeOperation, type Client, type Exchange, type Operation, type OperationContext } from '@urql/core';

import { debugLogger } from '../shared/debug';
import type { Transport } from '../shared/graphql';
import type { ListScope } from '../shared/list-scope';
import type { PageWindow } from '../shared/page-window';
import { createPageLedger } from '../shared/request-ledger';
import { keptRowsSignal, readSelectedKeys, SELECTION_CHANGED_EVENT, wantedRowsSignal } from '../shared/selection-signal';
import { LIST_VIEW_ATTRIBUTE, LIST_VIEW_PROTOCOL, listOrderSignal, listRowsSignal, listStateSignal, listViewSignal } from '../shared/list-signal';
import { GUARD_ATTRIBUTE, GUARD_READY, refreshRequestSignal, refreshResultSignal, type RefreshOutcome } from '../shared/refresh-signal';
import { createKeptRows, type KeptRows } from './kept-rows';
import type { Variables } from './list-families';
import { crawlList, type CrawledList } from './list-crawl';
import { crawlDocumentOf } from './crawl-document';
import { listExchange } from './list-exchange';
import type { ViewHost } from './list-view';
import { createListViews, type ListViews } from './list-views';
import { createUserCardsCache, type UserCardsCache } from './user-cards-cache';

const REDRIVE_POLICY = 'network-only';
const REDRIVE_MARKER = Symbol('senkutools-redrive');

type MarkedContext = OperationContext & { [REDRIVE_MARKER]?: boolean };

interface Guard {
  pageWindow: PageWindow;
  debug: (...details: unknown[]) => void;
  sleep: (delayMs: number) => Promise<void>;
  queue: Promise<unknown>;
  client: Client | null;
  siteClient: Client | null;
  cache: UserCardsCache | null;
}

interface InventoryGuard {
  exchanges: Exchange[];
  attach: (client: Client, siteClient?: Client) => void;
}

const sleepIn =
  (pageWindow: PageWindow) =>
  (delayMs: number): Promise<void> =>
    delayMs > 0 ? new Promise<void>((resolve) => pageWindow.setTimeout(resolve, delayMs)) : Promise.resolve();

const publish = (guard: Guard, eventName: string, detail: string) =>
  guard.pageWindow.document.dispatchEvent(new guard.pageWindow.CustomEvent(eventName, { detail }));

function readSiteCache(guard: Guard, operation: Operation): unknown {
  const siteClient = guard.siteClient;
  if (!siteClient) return null;
  try {
    return siteClient.readQuery(operation.query, operation.variables, { requestPolicy: 'cache-only' })?.data ?? null;
  } catch {
    return null;
  }
}

const turned = (list: CrawledList): CrawledList => ({ ...list, rows: [...list.rows].reverse() });

function findWholeList(cache: UserCardsCache, variables: Variables): CrawledList | null {
  const oldestFirst = cache.completeListOf({ ...variables, orderDirection: 'ASC' });
  return cache.completeListOf(variables) ?? (oldestFirst && turned(oldestFirst));
}

function crawlForView(guard: Guard, ...[operation, take, signal]: Parameters<ViewHost['crawl']>): ReturnType<ViewHost['crawl']> {
  const crawlDocument = crawlDocumentOf(operation.query);
  const url: unknown = operation.context.url;
  if (!crawlDocument || typeof url !== 'string' || url === '') {
    guard.debug('list view cannot crawl', { hasDocument: crawlDocument !== null, hasUrl: typeof url === 'string' });
    return Promise.resolve(false);
  }
  const { text, pageSize } = crawlDocument;
  const variables: Variables = operation.variables ?? {};
  const { cache } = guard;
  const whole = cache && findWholeList(cache, variables);
  if (whole) {
    const { rows, ...typeNames } = whole;
    guard.debug('list view reuses a whole list', { rows: rows.length });
    take({ head: rows, tail: [], loaded: rows.length, total: rows.length, isWhole: true, pageSize, ...typeNames });
    return Promise.resolve(true);
  }
  const route = guard.pageWindow.location.pathname;
  const startedEpoch = cache?.mutationEpoch() ?? 0;
  const transport: Transport = {
    fetch: (input, init) => guard.pageWindow.fetch(input, init),
    sleep: guard.sleep,
    random: Math.random,
    endpoint: url,
    ledger: createPageLedger(),
  };
  return crawlList({ text, variables, transport, signal, onPart: (part) => take({ ...part, pageSize }) }).then((crawled) => {
    if (!signal.aborted && cache?.mutationEpoch() === startedEpoch) cache.storeCompleteList(variables, route, crawled);
    return true;
  });
}

function redriveList(guard: Guard, operation: Operation): void {
  const context: MarkedContext = { ...operation.context, requestPolicy: REDRIVE_POLICY, [REDRIVE_MARKER]: true };
  guard.client?.reexecuteOperation(makeOperation(operation.kind, operation, context));
}

const createGuardViews = (guard: Guard): ListViews =>
  createListViews({
    isReady: () => guard.client !== null,
    crawl: (...request) => crawlForView(guard, ...request),
    redrive: (operation) => redriveList(guard, operation),
    publishState: (scope, state) => publish(guard, listStateSignal.name, listStateSignal.encode({ scope, ...state })),
    publishRows: (scope, rows) => publish(guard, listRowsSignal.name, listRowsSignal.encode({ scope, ...rows })),
    debug: guard.debug,
  });

function createGuardKeptRows(guard: Guard, listViews: ListViews): KeptRows {
  let publishedCount = 0;
  return createKeptRows({
    readSelected: () => readSelectedKeys(guard.pageWindow.document),
    readServed: listViews.readServed,
    publishCount: (count) => {
      if (count === publishedCount) return;
      publishedCount = count;
      publish(guard, keptRowsSignal.name, keptRowsSignal.encode({ count }));
    },
    redrive: (operation) => redriveList(guard, operation),
  });
}

function enqueueRefresh(guard: Guard, run: () => Promise<RefreshOutcome>): Promise<RefreshOutcome> {
  const outcome = guard.queue.then(run);
  guard.queue = outcome.then(
    () => undefined,
    () => undefined
  );
  return outcome;
}

function refreshOnRequest(guard: Guard, cache: UserCardsCache, listViews: ListViews, scope: ListScope): Promise<RefreshOutcome> {
  if (!guard.client) return Promise.resolve('nothing');
  const route = guard.pageWindow.location.pathname;
  if (!cache.hasScope(scope, route)) {
    listViews.restart(scope);
    return Promise.resolve('nothing');
  }
  return enqueueRefresh(guard, () => {
    const refreshPromise = cache.refreshScope(scope, route);
    listViews.restart(scope);
    return refreshPromise;
  });
}

const publishRefreshResult = (guard: Guard, scope: ListScope, outcome: RefreshOutcome) =>
  guard.pageWindow.document.dispatchEvent(
    new guard.pageWindow.CustomEvent(refreshResultSignal.name, { detail: refreshResultSignal.encode({ scope, outcome }) })
  );

function handleRefreshRequest(guard: Guard, cache: UserCardsCache, listViews: ListViews, event: Event): void {
  const scope = refreshRequestSignal.read(event)?.scope;
  if (!scope) return;
  void refreshOnRequest(guard, cache, listViews, scope)
    .catch((): RefreshOutcome => 'failed')
    .then((outcome) => publishRefreshResult(guard, scope, outcome));
}

function handleListSwitch(listViews: ListViews, event: Event): void {
  const listSwitch = listViewSignal.read(event);
  if (!listSwitch) return;
  if (listSwitch.isOn) listViews.start(listSwitch.scope, listSwitch.sort);
  else listViews.stop(listSwitch.scope);
}

function handleListOrder(listViews: ListViews, event: Event): void {
  const scopedOrder = listOrderSignal.read(event);
  if (!scopedOrder) return;
  const { scope, ...order } = scopedOrder;
  listViews.receiveOrder(scope, order);
}

function attach(guard: Guard, client: Client, siteClient?: Client): void {
  guard.client = client;
  guard.siteClient = siteClient ?? null;
  const root = guard.pageWindow.document.documentElement;
  root.setAttribute(GUARD_ATTRIBUTE, GUARD_READY);
  root.setAttribute(LIST_VIEW_ATTRIBUTE, String(LIST_VIEW_PROTOCOL));
  guard.debug('urql client', 'attached');
}

export function installInventoryGuard(pageWindow: PageWindow): InventoryGuard {
  const guard: Guard = {
    pageWindow,
    debug: debugLogger(pageWindow),
    sleep: sleepIn(pageWindow),
    queue: Promise.resolve(),
    client: null,
    siteClient: null,
    cache: null,
  };
  const cache = createUserCardsCache({
    fetch: (input, init) => pageWindow.fetch(input, init),
    sleep: guard.sleep,
    random: Math.random,
    pathname: () => pageWindow.location.pathname,
    readSiteCache: (operation) => readSiteCache(guard, operation),
    isRedrive: (context) => (context as MarkedContext)[REDRIVE_MARKER] === true,
    debug: guard.debug,
  });
  guard.cache = cache;
  const listViews = createGuardViews(guard);
  const keptRows = createGuardKeptRows(guard, listViews);
  pageWindow.document.addEventListener(refreshRequestSignal.name, (event) => handleRefreshRequest(guard, cache, listViews, event));
  pageWindow.document.addEventListener(listViewSignal.name, (event) => handleListSwitch(listViews, event));
  pageWindow.document.addEventListener(listOrderSignal.name, (event) => handleListOrder(listViews, event));
  pageWindow.document.addEventListener(SELECTION_CHANGED_EVENT, keptRows.refresh);
  pageWindow.document.addEventListener(wantedRowsSignal.name, (event) => keptRows.bring(wantedRowsSignal.read(event)?.keys ?? []));
  return {
    exchanges: [keptRows.exchange, listExchange(listViews), cache.exchange],
    attach: (client, siteClient) => attach(guard, client, siteClient),
  };
}
