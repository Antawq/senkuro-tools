import { makeOperation, type Client, type Exchange, type Operation, type OperationContext } from '@urql/core';

import { debugLogger } from '../shared/debug';
import type { Transport } from '../shared/graphql';
import type { ListScope } from '../shared/list-scope';
import type { PageWindow } from '../shared/page-window';
import { createPageLedger } from '../shared/request-ledger';
import { PRICE_VIEW_ATTRIBUTE, PRICE_VIEW_PROTOCOL, priceOrderSignal, priceRowsSignal, priceStateSignal, priceViewSignal } from '../shared/price-signal';
import { GUARD_ATTRIBUTE, GUARD_READY, refreshRequestSignal, refreshResultSignal, type RefreshOutcome } from '../shared/refresh-signal';
import { listScopeOf, type Variables } from './list-families';
import { crawlList } from './price-crawl';
import { crawlDocumentOf } from './price-document';
import { priceExchange } from './price-exchange';
import type { ViewHost } from './price-view';
import { createPriceViews, type PriceViews } from './price-views';
import { createUserCardsCache, type UserCardsCache } from './user-cards-cache';

const REDRIVE_POLICY = 'network-only';
const REDRIVE_MARKER = Symbol('senkutools-redrive');
const VIEWS_RESTARTED_BY_REFRESH: readonly ListScope[] = ['picker'];
const CACHED_CRAWL_SCOPES: readonly ListScope[] = ['picker'];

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

function crawlForView(guard: Guard, ...[operation, report, signal]: Parameters<ViewHost['crawl']>): ReturnType<ViewHost['crawl']> {
  const crawlDocument = crawlDocumentOf(operation.query);
  const url: unknown = operation.context.url;
  if (!crawlDocument || typeof url !== 'string' || url === '') {
    guard.debug('price view cannot crawl', { hasDocument: crawlDocument !== null, hasUrl: typeof url === 'string' });
    return Promise.resolve(null);
  }
  const variables: Variables = operation.variables ?? {};
  const scope = listScopeOf(variables);
  const canReuseCache = scope !== null && CACHED_CRAWL_SCOPES.includes(scope);
  const cachedComplete = canReuseCache ? (guard.cache?.completeListOf(variables) ?? null) : null;
  if (cachedComplete) {
    guard.debug('price view reused cached picker list', { rows: cachedComplete.rows.length });
    report(cachedComplete.rows.length, cachedComplete.rows.length);
    return Promise.resolve({ ...cachedComplete, pageSize: crawlDocument.pageSize });
  }
  const route = guard.pageWindow.location.pathname;
  const startedEpoch = guard.cache?.mutationEpoch() ?? 0;
  const transport: Transport = {
    fetch: (input, init) => guard.pageWindow.fetch(input, init),
    sleep: guard.sleep,
    random: Math.random,
    endpoint: url,
    ledger: createPageLedger(),
  };
  return crawlList({ text: crawlDocument.text, variables, transport, signal, onProgress: report }).then((crawled) => {
    if (canReuseCache && !signal.aborted && guard.cache?.mutationEpoch() === startedEpoch) {
      guard.cache.storeCompleteList(variables, route, crawled);
    }
    return { ...crawled, pageSize: crawlDocument.pageSize };
  });
}

function redriveList(guard: Guard, operation: Operation): void {
  const context: MarkedContext = { ...operation.context, requestPolicy: REDRIVE_POLICY, [REDRIVE_MARKER]: true };
  guard.client?.reexecuteOperation(makeOperation(operation.kind, operation, context));
}

const createGuardViews = (guard: Guard): PriceViews =>
  createPriceViews({
    isReady: () => guard.client !== null,
    crawl: (...request) => crawlForView(guard, ...request),
    redrive: (operation) => redriveList(guard, operation),
    publishState: (scope, state) => publish(guard, priceStateSignal.name, priceStateSignal.encode({ scope, ...state })),
    publishRows: (scope, rows) => publish(guard, priceRowsSignal.name, priceRowsSignal.encode({ scope, ...rows })),
    debug: guard.debug,
  });

function enqueueRefresh(guard: Guard, run: () => Promise<RefreshOutcome>): Promise<RefreshOutcome> {
  const outcome = guard.queue.then(run);
  guard.queue = outcome.then(
    () => undefined,
    () => undefined
  );
  return outcome;
}

function refreshOnRequest(guard: Guard, cache: UserCardsCache, priceViews: PriceViews, scope: ListScope): Promise<RefreshOutcome> {
  if (!guard.client) return Promise.resolve('nothing');
  const route = guard.pageWindow.location.pathname;
  if (!cache.hasScope(scope, route)) {
    if (VIEWS_RESTARTED_BY_REFRESH.includes(scope)) priceViews.restart(scope);
    return Promise.resolve('nothing');
  }
  return enqueueRefresh(guard, () => {
    const refreshPromise = cache.refreshScope(scope, route);
    if (VIEWS_RESTARTED_BY_REFRESH.includes(scope)) priceViews.restart(scope);
    return refreshPromise;
  });
}

const publishRefreshResult = (guard: Guard, scope: ListScope, outcome: RefreshOutcome) =>
  guard.pageWindow.document.dispatchEvent(
    new guard.pageWindow.CustomEvent(refreshResultSignal.name, { detail: refreshResultSignal.encode({ scope, outcome }) })
  );

function handleRefreshRequest(guard: Guard, cache: UserCardsCache, priceViews: PriceViews, event: Event): void {
  const scope = refreshRequestSignal.read(event)?.scope;
  if (!scope) return;
  void refreshOnRequest(guard, cache, priceViews, scope)
    .catch((): RefreshOutcome => 'failed')
    .then((outcome) => publishRefreshResult(guard, scope, outcome));
}

function handlePriceSwitch(priceViews: PriceViews, event: Event): void {
  const priceSwitch = priceViewSignal.read(event);
  if (!priceSwitch) return;
  if (priceSwitch.isOn) priceViews.start(priceSwitch.scope, priceSwitch.sort);
  else priceViews.stop(priceSwitch.scope);
}

function handlePriceOrder(priceViews: PriceViews, event: Event): void {
  const scopedOrder = priceOrderSignal.read(event);
  if (!scopedOrder) return;
  const { scope, ...order } = scopedOrder;
  priceViews.receiveOrder(scope, order);
}

function attach(guard: Guard, client: Client, siteClient?: Client): void {
  guard.client = client;
  guard.siteClient = siteClient ?? null;
  const root = guard.pageWindow.document.documentElement;
  root.setAttribute(GUARD_ATTRIBUTE, GUARD_READY);
  root.setAttribute(PRICE_VIEW_ATTRIBUTE, String(PRICE_VIEW_PROTOCOL));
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
  const priceViews = createGuardViews(guard);
  pageWindow.document.addEventListener(refreshRequestSignal.name, (event) => handleRefreshRequest(guard, cache, priceViews, event));
  pageWindow.document.addEventListener(priceViewSignal.name, (event) => handlePriceSwitch(priceViews, event));
  pageWindow.document.addEventListener(priceOrderSignal.name, (event) => handlePriceOrder(priceViews, event));
  return {
    exchanges: [priceExchange(priceViews), cache.exchange],
    attach: (client, siteClient) => attach(guard, client, siteClient),
  };
}
