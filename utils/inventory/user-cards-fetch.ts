import { print, type DocumentNode } from '@0no-co/graphql.web';
import { CombinedError, formatDocument, type Operation } from '@urql/core';

import { MS_PER_SECOND } from '../shared/time';
import { rowKeyOf } from './inventory-patch';
import { CURSOR_KEY, LIST_OPERATION, type Variables } from './list-families';
import { DEFAULT_CONNECTION_TYPE, DEFAULT_PAGE_INFO_TYPE, type Row, type RowNode } from './price-crawl';

const MAX_FETCH_ATTEMPTS = 3;
const BASE_RETRY_DELAY_MS = 500;
const RETRY_BACKOFF_FACTOR = 2;
const MAX_RETRY_WAIT_MS = 8000;
const RETRY_JITTER = 0.25;
const HTTP_TIMEOUT = 408;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_BAD_REQUEST = 400;
const HTTP_UNPROCESSABLE = 422;
const RETRIED_STATUSES = new Set([HTTP_TIMEOUT, HTTP_TOO_MANY_REQUESTS, 502, 503, 504]);
const CURSOR_ERROR_STATUSES = new Set([HTTP_BAD_REQUEST, HTTP_UNPROCESSABLE]);
const AUTH_ERROR_CODES = new Set(['NOT_AUTHORIZED', 'UNAUTHENTICATED']);

export interface DecodedPage {
  rows: Row[];
  hasNextPage: boolean;
  endCursor: string | null;
  connectionType: string;
  pageInfoType: string;
}

export type PageFetchOutcome = { ok: true; page: DecodedPage } | { ok: false; error: Error; isCursorFailure: boolean; isAborted: boolean };

export interface PageFetchTransport {
  fetch: typeof fetch;
  sleep: (delayMs: number) => Promise<void>;
  random: () => number;
}

interface ConnectionShape {
  __typename?: unknown;
  edges?: ({ __typename?: unknown; node?: RowNode | null } | null)[] | null;
  pageInfo?: { __typename?: unknown; hasNextPage?: unknown; endCursor?: unknown } | null;
}

interface GraphErrorShape {
  message?: unknown;
  extensions?: { code?: unknown } | null;
}

const printedDocuments = new WeakMap<DocumentNode, string>();

const isRecord = (candidate: unknown): candidate is Record<string, unknown> => typeof candidate === 'object' && candidate !== null && !Array.isArray(candidate);

const typeNameOf = (candidate: unknown, fallback: string): string => (typeof candidate === 'string' && candidate !== '' ? candidate : fallback);

function queryTextOf(query: DocumentNode): string {
  const cached = printedDocuments.get(query);
  if (cached !== undefined) return cached;
  const formatted = print(formatDocument(query));
  printedDocuments.set(query, formatted);
  return formatted;
}

export function decodeUserCardsPage(graphData: unknown): DecodedPage | null {
  if (!isRecord(graphData) || !isRecord(graphData.userCards)) return null;
  const connection = graphData.userCards as ConnectionShape;
  if (!Array.isArray(connection.edges)) return null;
  const rows: Row[] = [];
  const seenKeys = new Set<string>();
  for (const edge of connection.edges) {
    if (!edge || !isRecord(edge.node)) continue;
    const row = edge as Row;
    const key = rowKeyOf(row);
    if (key !== null) {
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
    }
    rows.push(row);
  }
  const rawCursor = connection.pageInfo?.endCursor;
  const endCursor = typeof rawCursor === 'string' && rawCursor !== '' ? rawCursor : null;
  const hasNextPage = connection.pageInfo?.hasNextPage === true && endCursor !== null;
  return {
    rows,
    hasNextPage,
    endCursor: hasNextPage ? endCursor : null,
    connectionType: typeNameOf(connection.__typename, DEFAULT_CONNECTION_TYPE),
    pageInfoType: typeNameOf(connection.pageInfo?.__typename, DEFAULT_PAGE_INFO_TYPE),
  };
}

const backoffDelayMs = (attempt: number, random: () => number): number =>
  Math.min(BASE_RETRY_DELAY_MS * RETRY_BACKOFF_FACTOR ** (attempt - 1), MAX_RETRY_WAIT_MS) * (1 + random() * RETRY_JITTER);

function retryWaitMs(reply: Response, attempt: number, random: () => number): number {
  const retryAfter = reply.headers.get('retry-after');
  if (retryAfter && /^\d+$/.test(retryAfter)) return Number(retryAfter) * MS_PER_SECOND;
  return reply.status === HTTP_TOO_MANY_REQUESTS ? Number.POSITIVE_INFINITY : backoffDelayMs(attempt, random);
}

function waitAbortable(sleep: (delayMs: number) => Promise<void>, delayMs: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const onAbort = () => resolve(false);
    signal.addEventListener('abort', onAbort, { once: true });
    sleep(delayMs).then(
      () => {
        signal.removeEventListener('abort', onAbort);
        resolve(!signal.aborted);
      },
      () => {
        signal.removeEventListener('abort', onAbort);
        resolve(false);
      }
    );
  });
}

function buildRequestInit(operation: Operation, cursor: string | null, signal: AbortSignal): RequestInit {
  const rawOptions = operation.context.fetchOptions;
  const resolved = typeof rawOptions === 'function' ? rawOptions() : (rawOptions ?? {});
  const headers = new Headers(resolved.headers);
  if (!headers.has('accept')) headers.set('accept', 'application/json');
  headers.set('content-type', 'application/json');
  const variables: Variables = { ...(operation.variables as Variables | undefined), [CURSOR_KEY]: cursor };
  const body = JSON.stringify({
    query: queryTextOf(operation.query),
    operationName: LIST_OPERATION,
    variables,
  });
  return { ...resolved, method: 'POST', headers, body, signal };
}

const isAuthGraphError = (entry: unknown): boolean => {
  const code = isRecord(entry) && isRecord(entry.extensions) ? (entry as GraphErrorShape).extensions?.code : undefined;
  return typeof code === 'string' && AUTH_ERROR_CODES.has(code);
};

async function parseHttpReply(reply: Response, hasCursorArgument: boolean): Promise<PageFetchOutcome> {
  if (!reply.ok) {
    return {
      ok: false,
      error: new Error(`http ${reply.status}`),
      isCursorFailure: hasCursorArgument && CURSOR_ERROR_STATUSES.has(reply.status),
      isAborted: false,
    };
  }
  let parsed: unknown;
  try {
    parsed = await reply.json();
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error : new Error('invalid json'),
      isCursorFailure: false,
      isAborted: false,
    };
  }
  if (!isRecord(parsed)) {
    return { ok: false, error: new Error('invalid graphql reply'), isCursorFailure: false, isAborted: false };
  }
  if (Array.isArray(parsed.errors) && parsed.errors.length > 0) {
    const graphError = new CombinedError({
      graphQLErrors: parsed.errors as ConstructorParameters<typeof CombinedError>[0]['graphQLErrors'],
    });
    return {
      ok: false,
      error: graphError,
      isCursorFailure: hasCursorArgument && !parsed.errors.some(isAuthGraphError),
      isAborted: false,
    };
  }
  const page = decodeUserCardsPage(parsed.data);
  if (!page) {
    return { ok: false, error: new Error('missing userCards connection'), isCursorFailure: false, isAborted: false };
  }
  return { ok: true, page };
}

const abortedOutcome = (): PageFetchOutcome => ({
  ok: false,
  error: new Error('request aborted'),
  isCursorFailure: false,
  isAborted: true,
});

export async function fetchUserCardsPage(
  operation: Operation,
  cursor: string | null,
  transport: PageFetchTransport,
  signal: AbortSignal
): Promise<PageFetchOutcome> {
  const url: unknown = operation.context.url;
  if (typeof url !== 'string' || url === '') {
    return { ok: false, error: new Error('missing graphql url'), isCursorFailure: false, isAborted: false };
  }
  const fetchFn = operation.context.fetch ?? transport.fetch;
  const hasCursorArgument = cursor !== null;
  for (let attempt = 1; ; attempt++) {
    if (signal.aborted) return abortedOutcome();
    let reply: Response;
    try {
      reply = await fetchFn(url, buildRequestInit(operation, cursor, signal));
    } catch (error) {
      if (signal.aborted) return abortedOutcome();
      if (attempt >= MAX_FETCH_ATTEMPTS) {
        return {
          ok: false,
          error: error instanceof Error ? error : new Error('network error'),
          isCursorFailure: false,
          isAborted: false,
        };
      }
      const canContinue = await waitAbortable(transport.sleep, backoffDelayMs(attempt, transport.random), signal);
      if (!canContinue) return abortedOutcome();
      continue;
    }
    if (RETRIED_STATUSES.has(reply.status) && attempt < MAX_FETCH_ATTEMPTS) {
      const waitMs = retryWaitMs(reply, attempt, transport.random);
      if (waitMs <= MAX_RETRY_WAIT_MS) {
        reply.body?.cancel().catch(() => undefined);
        const canContinue = await waitAbortable(transport.sleep, waitMs, signal);
        if (!canContinue) return abortedOutcome();
        continue;
      }
    }
    return parseHttpReply(reply, hasCursorArgument);
  }
}
