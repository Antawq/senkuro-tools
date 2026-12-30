import {
  getOperationName,
  makeErrorResult,
  makeOperation,
  makeResult,
  type Exchange,
  type Operation,
  type OperationContext,
  type OperationResult,
} from '@urql/core';
import { filter, makeSubject, map, merge, pipe, share, tap, type Subject } from 'wonka';

import type { ListScope } from '../shared/list-scope';
import type { RefreshOutcome } from '../shared/refresh-signal';
import { isSettled } from '../shared/urql-result';
import { isForgeSuccess, patchRowsAfterForge, patchRowsAfterLock, readForgeChange, readLockChange, rowKeyOf } from './inventory-patch';
import { CURSOR_KEY, cursorOf, familyIdOf, listScopeOf, listVariablesOf, withoutCursor, type Variables } from './list-families';
import type { CrawledList, Row } from './price-crawl';
import { hasPrivateCursor } from './price-private';
import type { PageAnswer } from './price-view';
import { decodeUserCardsPage, fetchUserCardsPage, type DecodedPage, type PageFetchOutcome, type PageFetchTransport } from './user-cards-fetch';

export const INITIAL_CACHED_ROW_COUNT = 60;
export const CACHED_PAGE_STEP_COUNT = 60;
export const MAX_CACHED_FAMILIES = 12;

const CACHE_CURSOR_PREFIX = 'senkutools:cache:';
const CACHE_CURSOR_PATTERN = /^senkutools:cache:(\d+):(\d+):(\d+)$/;
const LOCK_OPERATION = 'bulkUpdateUserCardLock';
const FORGE_OPERATION = 'forgeCards';
const RESTORE_FORGE_OPERATION = 'restoreForge';
const FLAGGED_INVALIDATING_OPERATIONS = new Set(['acceptCardTrade', 'acceptCardOffer']);
const UNFLAGGED_INVALIDATING_OPERATIONS = new Set([RESTORE_FORGE_OPERATION, 'openCardPack', 'bulkChooseCardPackOpen', 'claimCardDrop']);

export interface ParsedCacheCursor {
  resetGeneration: number;
  revision: number;
  offset: number;
}

export interface UserCardsCacheHost extends PageFetchTransport {
  pathname: () => string;
  readSiteCache: (operation: Operation) => unknown;
  isRedrive: (context: OperationContext) => boolean;
  debug: (...details: unknown[]) => void;
}

export interface UserCardsCache {
  exchange: Exchange;
  hasScope: (scope: ListScope, route: string) => boolean;
  refreshScope: (scope: ListScope, route: string) => Promise<RefreshOutcome>;
  completeListOf: (variables: Variables) => CrawledList | null;
  storeCompleteList: (variables: Variables, route: string, list: CrawledList) => void;
  mutationEpoch: () => number;
}

interface CachedFamily {
  id: string;
  filters: Variables;
  route: string;
  resetGeneration: number;
  revision: number;
  rows: Row[];
  hasNextPage: boolean;
  serverEndCursor: string | null;
  previousServerEndCursor: string | null;
  hasBeenPatched: boolean;
  connectionType: string;
  pageInfoType: string;
}

interface ActiveQuery {
  operation: Operation;
  familyId: string;
  scope: ListScope | null;
  route: string;
  shownCount: number;
}

interface InFlightFetch {
  key: string;
  familyId: string;
  controller: AbortController;
  waiterIds: Set<number>;
  promise: Promise<PageFetchOutcome>;
}

interface CacheState {
  host: UserCardsCacheHost;
  families: Map<string, CachedFamily>;
  activeQueries: Map<number, ActiveQuery>;
  inFlight: Map<string, InFlightFetch>;
  answers: Subject<OperationResult>;
  lastResetGeneration: number;
  lastInternalWaiterId: number;
  hasInventoryMutated: boolean;
  mutationCount: number;
}

export const createCacheCursor = (resetGeneration: number, revision: number, offset: number): string =>
  `${CACHE_CURSOR_PREFIX}${resetGeneration}:${revision}:${offset}`;

export const isCacheCursor = (candidate: unknown): candidate is string => typeof candidate === 'string' && candidate.startsWith(CACHE_CURSOR_PREFIX);

export function parseCacheCursor(candidate: unknown): ParsedCacheCursor | null {
  if (typeof candidate !== 'string') return null;
  const matched = CACHE_CURSOR_PATTERN.exec(candidate);
  if (!matched) return null;
  return {
    resetGeneration: Number(matched[1]),
    revision: Number(matched[2]),
    offset: Number(matched[3]),
  };
}

const isRecord = (candidate: unknown): candidate is Record<string, unknown> => typeof candidate === 'object' && candidate !== null && !Array.isArray(candidate);

const withCursor = (operation: Operation, cursor: string | null): Operation =>
  makeOperation(operation.kind, { ...operation, variables: { ...(operation.variables as Variables | undefined), [CURSOR_KEY]: cursor } }, operation.context);

function appendUniqueRows(existing: readonly Row[], incoming: readonly Row[]): Row[] {
  const seenKeys = new Set<string>();
  for (const row of existing) {
    const key = rowKeyOf(row);
    if (key !== null) seenKeys.add(key);
  }
  const merged = [...existing];
  for (const row of incoming) {
    const key = rowKeyOf(row);
    if (key !== null) {
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
    }
    merged.push(row);
  }
  return merged;
}

function sliceAnswer(family: CachedFamily, shownCount: number): PageAnswer {
  const end = Math.min(family.rows.length, shownCount);
  const hasMore = end < family.rows.length || family.hasNextPage;
  return {
    userCards: {
      __typename: family.connectionType,
      edges: family.rows.slice(0, end),
      pageInfo: {
        __typename: family.pageInfoType,
        hasNextPage: hasMore,
        endCursor: hasMore ? createCacheCursor(family.resetGeneration, family.revision, end) : null,
      },
    },
  };
}

function isFamilyActive(state: CacheState, familyId: string): boolean {
  for (const active of state.activeQueries.values()) {
    if (active.familyId === familyId) return true;
  }
  return false;
}

function pruneIdleFamilies(state: CacheState): void {
  if (state.families.size <= MAX_CACHED_FAMILIES) return;
  for (const id of [...state.families.keys()]) {
    if (state.families.size <= MAX_CACHED_FAMILIES) return;
    if (!isFamilyActive(state, id)) state.families.delete(id);
  }
}

function touchFamily(state: CacheState, family: CachedFamily): void {
  state.families.delete(family.id);
  state.families.set(family.id, family);
  pruneIdleFamilies(state);
}

function createFamilyFromPage(state: CacheState, id: string, filters: Variables, route: string, page: DecodedPage): CachedFamily {
  state.lastResetGeneration += 1;
  const family: CachedFamily = {
    id,
    filters,
    route,
    resetGeneration: state.lastResetGeneration,
    revision: 0,
    rows: page.rows,
    hasNextPage: page.hasNextPage,
    serverEndCursor: page.endCursor,
    previousServerEndCursor: null,
    hasBeenPatched: false,
    connectionType: page.connectionType,
    pageInfoType: page.pageInfoType,
  };
  touchFamily(state, family);
  return family;
}

function abortFamilyFlights(state: CacheState, familyId: string): void {
  for (const [key, flight] of [...state.inFlight.entries()]) {
    if (flight.familyId !== familyId) continue;
    state.inFlight.delete(key);
    flight.controller.abort();
  }
}

function evictFamily(state: CacheState, familyId: string): void {
  state.families.delete(familyId);
  abortFamilyFlights(state, familyId);
}

function releaseWaiter(state: CacheState, waiterId: number): void {
  for (const [key, flight] of [...state.inFlight.entries()]) {
    if (!flight.waiterIds.delete(waiterId)) continue;
    if (flight.waiterIds.size === 0) {
      state.inFlight.delete(key);
      flight.controller.abort();
    }
  }
}

function startDedupedFetch(state: CacheState, familyId: string, operation: Operation, cursor: string | null, waiterId: number): Promise<PageFetchOutcome> {
  const flightKey = `${familyId}\0${cursor ?? ''}`;
  const existing = state.inFlight.get(flightKey);
  if (existing) {
    existing.waiterIds.add(waiterId);
    return existing.promise;
  }
  const controller = new AbortController();
  const waiterIds = new Set<number>([waiterId]);
  const promise = fetchUserCardsPage(operation, cursor, state.host, controller.signal).finally(() => {
    if (state.inFlight.get(flightKey)?.controller === controller) state.inFlight.delete(flightKey);
  });
  state.inFlight.set(flightKey, { key: flightKey, familyId, controller, waiterIds, promise });
  return promise;
}

function emitToOperation(state: CacheState, operation: Operation, family: CachedFamily, shownCount: number, isStale = false): void {
  const active = state.activeQueries.get(operation.key);
  if (!active) return;
  const clamped = Math.min(family.rows.length, shownCount);
  active.shownCount = clamped;
  const pageResult = makeResult(operation, { data: sliceAnswer(family, clamped) });
  state.answers.next(isStale ? { ...pageResult, stale: true } : pageResult);
}

function emitPatchedFamily(state: CacheState, family: CachedFamily, previousRowCount: number): void {
  for (const active of state.activeQueries.values()) {
    if (active.familyId !== family.id) continue;
    const wasShowingAll = active.shownCount >= previousRowCount;
    const nextShown = wasShowingAll ? family.rows.length : Math.min(family.rows.length, active.shownCount);
    active.shownCount = nextShown;
    state.answers.next(makeResult(active.operation, { data: sliceAnswer(family, nextShown) }));
  }
}

function emitErrorToOperation(state: CacheState, operation: Operation, error: Error): void {
  if (!state.activeQueries.has(operation.key)) return;
  state.answers.next(makeErrorResult(operation, error));
}

function activeOperationsOf(state: CacheState, familyId: string): Operation[] {
  const matched: Operation[] = [];
  for (const active of state.activeQueries.values()) {
    if (active.familyId === familyId) matched.push(active.operation);
  }
  return matched;
}

function seedFromSiteCache(state: CacheState, familyId: string, filters: Variables, operation: Operation): CachedFamily | null {
  if (state.hasInventoryMutated) return null;
  const cachedData = state.host.readSiteCache(operation);
  const decoded = decodeUserCardsPage(cachedData);
  if (!decoded) return null;
  state.host.debug('userCards seeded from site cache', { familyId, rows: decoded.rows.length });
  return createFamilyFromPage(state, familyId, filters, state.host.pathname(), decoded);
}

function loadFirstPage(state: CacheState, familyId: string, filters: Variables, route: string, operation: Operation): Promise<boolean> {
  const startedEpoch = state.mutationCount;
  const waiterId = operation.key;
  return startDedupedFetch(state, familyId, operation, null, waiterId).then((outcome) => {
    if (outcome.ok) {
      if (state.mutationCount !== startedEpoch) return true;
      const family = createFamilyFromPage(state, familyId, filters, route, outcome.page);
      const shown = Math.min(family.rows.length, INITIAL_CACHED_ROW_COUNT);
      for (const activeOp of activeOperationsOf(state, familyId)) emitToOperation(state, activeOp, family, shown);
      return true;
    }
    if (!outcome.isAborted) emitErrorToOperation(state, operation, outcome.error);
    return outcome.isAborted;
  });
}

async function fetchWithCursorFallback(
  state: CacheState,
  family: CachedFamily,
  operation: Operation,
  cursor: string
): Promise<{ outcome: PageFetchOutcome; usedCursor: string | null; isFullReset: boolean }> {
  const primary = await startDedupedFetch(state, family.id, operation, cursor, operation.key);
  if (primary.ok || primary.isAborted || !primary.isCursorFailure || !family.hasBeenPatched || state.families.get(family.id) !== family) {
    return { outcome: primary, usedCursor: cursor, isFullReset: false };
  }
  if (family.previousServerEndCursor !== null) {
    state.host.debug('retrying patched cursor with previous anchor', { familyId: family.id });
    const previousOutcome = await startDedupedFetch(state, family.id, operation, family.previousServerEndCursor, operation.key);
    if (previousOutcome.ok || previousOutcome.isAborted) {
      return { outcome: previousOutcome, usedCursor: family.previousServerEndCursor, isFullReset: false };
    }
  }
  state.host.debug('recovering patched cursor from page 1', { familyId: family.id });
  const resetOutcome = await startDedupedFetch(state, family.id, operation, null, operation.key);
  return { outcome: resetOutcome, usedCursor: null, isFullReset: true };
}

function loadNextCachedPage(state: CacheState, family: CachedFamily, operation: Operation, targetEnd: number): void {
  const serverCursor = family.serverEndCursor;
  if (!family.hasNextPage || serverCursor === null) {
    emitToOperation(state, operation, family, family.rows.length);
    return;
  }
  const expectedGeneration = family.resetGeneration;
  const startedEpoch = state.mutationCount;
  void fetchWithCursorFallback(state, family, operation, serverCursor).then(({ outcome, usedCursor, isFullReset }) => {
    const current = state.families.get(family.id);
    if (!current || current.resetGeneration !== expectedGeneration) return;
    if (state.mutationCount !== startedEpoch) {
      if (state.activeQueries.has(operation.key)) loadNextCachedPage(state, current, operation, targetEnd);
      return;
    }
    if (!outcome.ok) {
      if (!outcome.isAborted) emitErrorToOperation(state, operation, outcome.error);
      return;
    }
    if (isFullReset) {
      const fresh = createFamilyFromPage(state, family.id, family.filters, family.route, outcome.page);
      emitToOperation(state, operation, fresh, Math.min(fresh.rows.length, INITIAL_CACHED_ROW_COUNT));
      return;
    }
    current.rows = appendUniqueRows(current.rows, outcome.page.rows);
    current.previousServerEndCursor = usedCursor;
    current.serverEndCursor = outcome.page.endCursor;
    current.hasNextPage = outcome.page.hasNextPage;
    touchFamily(state, current);
    emitToOperation(state, operation, current, Math.min(current.rows.length, targetEnd));
  });
}

function loadExternalServerCursor(state: CacheState, familyId: string, filters: Variables, route: string, operation: Operation, serverCursor: string): void {
  const startedEpoch = state.mutationCount;
  const existing = state.families.get(familyId) ?? seedFromSiteCache(state, familyId, filters, withCursor(operation, null));
  const expectedGeneration = existing?.resetGeneration ?? null;
  void startDedupedFetch(state, familyId, operation, serverCursor, operation.key).then((outcome) => {
    if (state.mutationCount !== startedEpoch) return;
    if (!outcome.ok) {
      if (!outcome.isAborted) emitErrorToOperation(state, operation, outcome.error);
      return;
    }
    const current = state.families.get(familyId);
    if (current && expectedGeneration === current.resetGeneration) {
      current.rows = appendUniqueRows(current.rows, outcome.page.rows);
      current.previousServerEndCursor = serverCursor;
      current.serverEndCursor = outcome.page.endCursor;
      current.hasNextPage = outcome.page.hasNextPage;
      touchFamily(state, current);
      emitToOperation(state, operation, current, current.rows.length);
      return;
    }
    const fresh = createFamilyFromPage(state, familyId, filters, route, outcome.page);
    emitToOperation(state, operation, fresh, fresh.rows.length);
  });
}

function handleListQuery(state: CacheState, operation: Operation, variables: Variables): void {
  const filters = withoutCursor(variables);
  const familyId = familyIdOf(filters);
  const route = state.host.pathname();
  const previousActive = state.activeQueries.get(operation.key);
  state.activeQueries.set(operation.key, {
    operation,
    familyId,
    scope: listScopeOf(filters),
    route,
    shownCount: previousActive?.shownCount ?? 0,
  });
  const candidateCursor = cursorOf(variables);
  const rawCursor = candidateCursor !== null && hasPrivateCursor(candidateCursor) ? null : candidateCursor;
  const cacheCursor = parseCacheCursor(rawCursor);
  const policy = operation.context.requestPolicy;
  const isNetworkOnly = policy === 'network-only' && !state.host.isRedrive(operation.context);
  const existing = state.families.get(familyId);

  if (!isNetworkOnly && cacheCursor !== null && existing && cacheCursor.resetGeneration === existing.resetGeneration) {
    touchFamily(state, existing);
    const targetEnd = cacheCursor.offset + CACHED_PAGE_STEP_COUNT;
    if (cacheCursor.offset < existing.rows.length) {
      emitToOperation(state, operation, existing, Math.min(existing.rows.length, targetEnd));
    } else {
      loadNextCachedPage(state, existing, operation, targetEnd);
    }
    return;
  }

  if (!isNetworkOnly && rawCursor !== null && cacheCursor === null) {
    loadExternalServerCursor(state, familyId, filters, route, operation, rawCursor);
    return;
  }

  if (!isNetworkOnly) {
    const family = existing ?? (rawCursor === null ? seedFromSiteCache(state, familyId, filters, operation) : null);
    if (family) {
      touchFamily(state, family);
      const isStale = policy === 'cache-and-network';
      emitToOperation(state, operation, family, Math.min(family.rows.length, INITIAL_CACHED_ROW_COUNT), isStale);
      if (isStale) void loadFirstPage(state, familyId, filters, route, operation);
      return;
    }
  }

  if (policy === 'cache-only') {
    state.answers.next(makeResult(operation, { data: undefined }));
    return;
  }

  void loadFirstPage(state, familyId, filters, route, operation);
}

function reloadActiveFamily(state: CacheState, familyId: string, route: string): Promise<boolean> {
  const activeOps = activeOperationsOf(state, familyId);
  const primary = activeOps[0];
  if (!primary) return Promise.resolve(true);
  const variables = listVariablesOf(primary);
  if (!variables) return Promise.resolve(true);
  const filters = withoutCursor(variables);
  const startedEpoch = state.mutationCount;
  state.lastInternalWaiterId -= 1;
  const waiterId = state.lastInternalWaiterId;
  return startDedupedFetch(state, familyId, primary, null, waiterId).then((outcome) => {
    if (outcome.ok) {
      if (state.mutationCount !== startedEpoch) return true;
      const family = createFamilyFromPage(state, familyId, filters, route, outcome.page);
      const shown = Math.min(family.rows.length, INITIAL_CACHED_ROW_COUNT);
      for (const activeOp of activeOperationsOf(state, familyId)) emitToOperation(state, activeOp, family, shown);
      return true;
    }
    if (!outcome.isAborted) {
      for (const activeOp of activeOperationsOf(state, familyId)) emitErrorToOperation(state, activeOp, outcome.error);
    }
    return false;
  });
}

function evictAndReload(state: CacheState, familyIds: Iterable<string>): void {
  const ids = [...new Set(familyIds)];
  for (const id of ids) evictFamily(state, id);
  const route = state.host.pathname();
  for (const id of ids) {
    if (isFamilyActive(state, id)) void reloadActiveFamily(state, id, route);
  }
}

function uncachedActiveIdsForUser(state: CacheState, userId: string): string[] {
  const ids = new Set<string>();
  for (const active of state.activeQueries.values()) {
    if (state.families.has(active.familyId)) continue;
    const variables = listVariablesOf(active.operation);
    if (variables?.userId === userId) ids.add(active.familyId);
  }
  return [...ids];
}

function applyLockMutation(state: CacheState, mutationResult: OperationResult): void {
  const lock = readLockChange(mutationResult);
  if (!lock) return;
  state.hasInventoryMutated = true;
  state.mutationCount += 1;
  for (const family of state.families.values()) {
    const patched = patchRowsAfterLock(family.rows, family.filters.userId, lock);
    if (!patched) continue;
    const previousRowCount = family.rows.length;
    family.rows = patched;
    family.revision += 1;
    emitPatchedFamily(state, family, previousRowCount);
  }
  const loadingIds = uncachedActiveIdsForUser(state, lock.userId);
  if (loadingIds.length > 0) evictAndReload(state, loadingIds);
}

function applyForgeMutation(state: CacheState, mutationResult: OperationResult): void {
  if (!isForgeSuccess(mutationResult)) return;
  state.hasInventoryMutated = true;
  state.mutationCount += 1;
  const forged = readForgeChange(mutationResult);
  if (!forged) {
    evictAndReload(state, [...state.families.keys(), ...[...state.activeQueries.values()].map((active) => active.familyId)]);
    return;
  }
  const evictedIds = uncachedActiveIdsForUser(state, forged.userId);
  for (const family of [...state.families.values()]) {
    if (family.filters.userId !== forged.userId) continue;
    const patchOutcome = patchRowsAfterForge(family.rows, family.filters, forged, { hasNextPage: family.hasNextPage });
    if (patchOutcome.status === 'unchanged') continue;
    if (patchOutcome.status === 'evict') {
      evictedIds.push(family.id);
      continue;
    }
    const previousRowCount = family.rows.length;
    family.rows = patchOutcome.rows;
    family.revision += 1;
    family.hasBeenPatched = true;
    emitPatchedFamily(state, family, previousRowCount);
  }
  state.host.debug('userCards handled forge', { cached: state.families.size, evicted: evictedIds.length });
  if (evictedIds.length > 0) evictAndReload(state, evictedIds);
}

function isInvalidatingSuccess(mutationResult: OperationResult, name: string): boolean {
  if (mutationResult.error || !isRecord(mutationResult.data)) return false;
  const mutationAnswer = mutationResult.data[name];
  if (FLAGGED_INVALIDATING_OPERATIONS.has(name)) return isRecord(mutationAnswer) && mutationAnswer.success === true;
  return UNFLAGGED_INVALIDATING_OPERATIONS.has(name) && Boolean(mutationAnswer);
}

function targetIdsForInvalidation(state: CacheState, mutationResult: OperationResult, name: string): string[] {
  const allIds = new Set<string>([...state.families.keys(), ...[...state.activeQueries.values()].map((active) => active.familyId)]);
  if (name !== RESTORE_FORGE_OPERATION || !isRecord(mutationResult.data)) return [...allIds];
  const restored = mutationResult.data[name];
  const userId = isRecord(restored) && typeof restored.userId === 'string' && restored.userId !== '' ? restored.userId : null;
  if (!userId) return [...allIds];
  return [...allIds].filter((id) => {
    const family = state.families.get(id);
    if (family) return family.filters.userId === userId;
    const active = [...state.activeQueries.values()].find((candidate) => candidate.familyId === id);
    const variables = active ? listVariablesOf(active.operation) : null;
    return variables?.userId === userId;
  });
}

function handleSettledMutation(state: CacheState, mutationResult: OperationResult): void {
  if (mutationResult.operation.kind !== 'mutation' || !isSettled(mutationResult)) return;
  const name = getOperationName(mutationResult.operation.query);
  if (!name) return;
  if (name === LOCK_OPERATION) return applyLockMutation(state, mutationResult);
  if (name === FORGE_OPERATION) return applyForgeMutation(state, mutationResult);
  if (!isInvalidatingSuccess(mutationResult, name)) return;
  state.hasInventoryMutated = true;
  state.mutationCount += 1;
  const evictedIds = targetIdsForInvalidation(state, mutationResult, name);
  state.host.debug('userCards invalidated', { mutation: name, evicted: evictedIds.length });
  evictAndReload(state, evictedIds);
}

function routeOperation(state: CacheState, operation: Operation): Operation | null {
  if (operation.kind === 'teardown') {
    if (!state.activeQueries.delete(operation.key)) return operation;
    releaseWaiter(state, operation.key);
    return null;
  }
  const variables = listVariablesOf(operation);
  if (!variables) return operation;
  handleListQuery(state, operation, variables);
  return null;
}

function hasScopeIn(state: CacheState, scope: ListScope, route: string): boolean {
  for (const family of state.families.values()) {
    if (listScopeOf(family.filters) === scope && family.route === route) return true;
  }
  for (const active of state.activeQueries.values()) {
    if (active.scope === scope && active.route === route) return true;
  }
  return false;
}

async function refreshScopeIn(state: CacheState, scope: ListScope, route: string): Promise<RefreshOutcome> {
  const targetIds = new Set<string>();
  const activeIds = new Set<string>();
  for (const family of state.families.values()) {
    if (listScopeOf(family.filters) === scope && family.route === route) targetIds.add(family.id);
  }
  for (const active of state.activeQueries.values()) {
    if (active.scope === scope && active.route === route) {
      targetIds.add(active.familyId);
      activeIds.add(active.familyId);
    }
  }
  if (targetIds.size === 0) return 'nothing';
  state.hasInventoryMutated = true;
  state.mutationCount += 1;
  for (const id of targetIds) evictFamily(state, id);
  let hasFailed = false;
  for (const id of activeIds) {
    const didSucceed = await reloadActiveFamily(state, id, route);
    if (!didSucceed) hasFailed = true;
  }
  state.host.debug('userCards refreshed on request', { scope, evicted: targetIds.size, reloaded: activeIds.size, failed: hasFailed });
  return hasFailed ? 'failed' : 'done';
}

function readCompleteList(state: CacheState, variables: Variables): CrawledList | null {
  const family = state.families.get(familyIdOf(variables));
  if (!family || family.hasNextPage) return null;
  touchFamily(state, family);
  return {
    rows: [...family.rows],
    connectionType: family.connectionType,
    pageInfoType: family.pageInfoType,
  };
}

function writeCompleteList(state: CacheState, variables: Variables, route: string, list: CrawledList): void {
  const filters = withoutCursor(variables);
  const id = familyIdOf(filters);
  const existing = state.families.get(id);
  const resetGeneration = existing ? existing.resetGeneration : ++state.lastResetGeneration;
  const revision = existing ? existing.revision + 1 : 0;
  const family: CachedFamily = {
    id,
    filters,
    route,
    resetGeneration,
    revision,
    rows: [...list.rows],
    hasNextPage: false,
    serverEndCursor: null,
    previousServerEndCursor: null,
    hasBeenPatched: false,
    connectionType: list.connectionType,
    pageInfoType: list.pageInfoType,
  };
  touchFamily(state, family);
}

export function createUserCardsCache(host: UserCardsCacheHost): UserCardsCache {
  const state: CacheState = {
    host,
    families: new Map(),
    activeQueries: new Map(),
    inFlight: new Map(),
    answers: makeSubject(),
    lastResetGeneration: 0,
    lastInternalWaiterId: 0,
    hasInventoryMutated: false,
    mutationCount: 0,
  };
  const exchange: Exchange =
    ({ forward }) =>
    (operations$) => {
      const forwarded$ = pipe(
        share(operations$),
        map((operation: Operation) => routeOperation(state, operation)),
        filter((operation): operation is Operation => operation !== null)
      );
      const downstream$ = pipe(
        forward(forwarded$),
        tap((operationResult: OperationResult) => handleSettledMutation(state, operationResult))
      );
      return merge([downstream$, state.answers.source]);
    };
  return {
    exchange,
    hasScope: (scope, route) => hasScopeIn(state, scope, route),
    refreshScope: (scope, route) => refreshScopeIn(state, scope, route),
    completeListOf: (variables) => readCompleteList(state, variables),
    storeCompleteList: (variables, route, list) => writeCompleteList(state, variables, route, list),
    mutationEpoch: () => state.mutationCount,
  };
}
