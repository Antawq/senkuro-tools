import { PRIMARY_DOMAIN } from './hosts';
import { createPageLedger, type RequestLedger } from './request-ledger';
import { MS_PER_SECOND } from './time';

export const API_ENDPOINT = `https://api.${PRIMARY_DOMAIN}/graphql`;

const TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 3;
const BASE_DELAY_MS = 500;
const BACKOFF_FACTOR = 2;
const MAX_WAIT_MS = 8000;
const JITTER = 0.25;
const HTTP_TOO_MANY_REQUESTS = 429;
const RETRIED_STATUSES = new Set([HTTP_TOO_MANY_REQUESTS, 502, 503, 504]);
const UNAUTHORIZED_CODES = new Set(['NOT_AUTHORIZED', 'UNAUTHENTICATED']);
const HTTP_UNAUTHORIZED = 401;
const JSON_HEADERS = { accept: 'application/json', 'content-type': 'application/json' };

const isRedirect = (status: number): boolean => status >= 300 && status < 400;

export type Failure = 'network' | 'redirect' | 'http' | 'decode' | 'graphql' | 'limit';

export class ApiError extends Error {
  readonly failure: Failure;
  readonly status: number | null;
  readonly unauthorized: boolean;

  constructor(failure: Failure, status: number | null = null, unauthorized = false) {
    super(status === null ? `api ${failure}` : `api ${failure} ${status}`);
    this.name = 'ApiError';
    this.failure = failure;
    this.status = status;
    this.unauthorized = unauthorized;
  }
}

export interface Transport {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  random: () => number;
  endpoint?: string;
  ledger?: RequestLedger;
}

const pageLedger = createPageLedger();

const browserTransport: Transport = {
  fetch: (input, init) => {
    pageLedger.note();
    return fetch(input, init);
  },
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  random: Math.random,
  ledger: pageLedger,
};

export type Variables = Readonly<Record<string, unknown>>;

const backoffMs = (attempt: number, random: () => number): number =>
  Math.min(BASE_DELAY_MS * BACKOFF_FACTOR ** (attempt - 1), MAX_WAIT_MS) * (1 + random() * JITTER);

const retryDelayMs = (response: Response, attempt: number, { random, ledger }: Transport): number => {
  const header = response.headers.get('retry-after');
  if (header && /^\d+$/.test(header)) return Number(header) * MS_PER_SECOND;
  if (response.status !== HTTP_TOO_MANY_REQUESTS) return backoffMs(attempt, random);
  return ledger ? 0 : Number.POSITIVE_INFINITY;
};

async function waitForTurn({ ledger, sleep }: Transport, signal: AbortSignal | undefined): Promise<void> {
  if (!ledger) return;
  for (let waitMs = ledger.waitMs(); waitMs > 0 && !signal?.aborted; waitMs = ledger.waitMs()) await sleep(waitMs);
}

const isUnauthorizedEntry = (entry: unknown): boolean => {
  const code = (entry as { extensions?: { code?: unknown } } | null)?.extensions?.code;
  return typeof code === 'string' && UNAUTHORIZED_CODES.has(code);
};

async function decode<T>(response: Response): Promise<T> {
  if (!response.ok) throw new ApiError('http', response.status, response.status === HTTP_UNAUTHORIZED);
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError('decode');
  }
  const { data, errors } = (payload && typeof payload === 'object' ? payload : {}) as { data?: unknown; errors?: unknown };
  if (Array.isArray(errors) && errors.length > 0) throw new ApiError('graphql', null, errors.some(isUnauthorizedEntry));
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new ApiError('decode');
  return data as T;
}

const timeoutSignal = (ms: number): AbortSignal => (typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(ms) : new AbortController().signal);

const combineSignals = (signal: AbortSignal | undefined, timeoutMs: number): AbortSignal => {
  if (!signal) return timeoutSignal(timeoutMs);
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([signal, timeoutSignal(timeoutMs)]);
  }
  return signal;
};

const isRedirected = (response: Response): boolean => response.type === 'opaqueredirect' || isRedirect(response.status);

async function send(request: RequestInit, transport: Transport, signal: AbortSignal | undefined): Promise<Response | null> {
  try {
    return await transport.fetch(transport.endpoint ?? API_ENDPOINT, { ...request, signal: combineSignals(signal, TIMEOUT_MS) });
  } catch {
    if (signal?.aborted) throw new ApiError('network');
    transport.ledger?.noteFailure();
    return null;
  }
}

async function sendInTurn(request: RequestInit, transport: Transport, signal: AbortSignal | undefined): Promise<Response | null> {
  await waitForTurn(transport, signal);
  if (signal?.aborted) throw new ApiError('network');
  const response = await send(request, transport, signal);
  if (response && isRedirected(response)) throw new ApiError('redirect', response.status || null);
  if (response?.status === HTTP_TOO_MANY_REQUESTS) transport.ledger?.close();
  return response;
}

const requestOf = (token: string | null, body: string): RequestInit => ({
  method: 'POST',
  headers: { ...JSON_HEADERS, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body,
  credentials: 'omit',
  redirect: 'manual',
  referrerPolicy: 'no-referrer',
});

function nextTryDelayMs(response: Response | null, attempt: number, transport: Transport): number | null {
  if (attempt >= MAX_ATTEMPTS) return null;
  if (!response) return backoffMs(attempt, transport.random);
  const delayMs = RETRIED_STATUSES.has(response.status) ? retryDelayMs(response, attempt, transport) : Number.POSITIVE_INFINITY;
  return delayMs <= MAX_WAIT_MS ? delayMs : null;
}

function readAnswer<T>(response: Response | null): Promise<T> {
  if (!response) throw new ApiError('network');
  return decode<T>(response);
}

export async function execute<T>(
  token: string | null,
  document: string,
  operationName: string,
  variables: Variables,
  transport: Transport = browserTransport,
  signal?: AbortSignal
): Promise<T> {
  const request = requestOf(token, JSON.stringify({ query: document, operationName, variables }));
  for (let attempt = 1; ; attempt++) {
    const response = await sendInTurn(request, transport, signal);
    const delayMs = nextTryDelayMs(response, attempt, transport);
    if (delayMs === null) return readAnswer<T>(response);
    response?.body?.cancel().catch(() => undefined);
    await transport.sleep(delayMs);
  }
}
