import { describe, expect, it } from 'vitest';

import { Client, cacheExchange, gql, makeResult, type Exchange, type Operation, type OperationResult } from '@urql/core';
import { filter, fromArray, mergeMap, pipe, subscribe } from 'wonka';

import type { Variables } from '../utils/inventory/list-families';
import type { Row, RowNode } from '../utils/inventory/price-crawl';
import {
  CACHED_PAGE_STEP_COUNT,
  INITIAL_CACHED_ROW_COUNT,
  MAX_CACHED_FAMILIES,
  createCacheCursor,
  createUserCardsCache,
  isCacheCursor,
  parseCacheCursor,
} from '../utils/inventory/user-cards-cache';
import { delegateExchange } from '../utils/shared/delegate-exchange';

const GRAPHQL = 'https://api.senkuro.me/graphql';

const LIST_QUERY = gql`
  query fetchUserCards($userId: ID!, $after: String, $orderField: UserCardOrderField, $orderDirection: OrderDirection, $rank: Filter, $modifier: Filter) {
    userCards(first: 20, userId: $userId, after: $after, orderBy: { field: $orderField, direction: $orderDirection }, rank: $rank, modifier: $modifier) {
      edges {
        node {
          userId
          quantity
          modifier
          shard
          locked
          card {
            id
            slug
            rank
            animated
            explicit
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

const FORGE_MUTATION = gql`
  mutation forgeCards($input: ForgeCardInput!) {
    forgeCards(input: $input) {
      userId
    }
  }
`;

const LOCK_MUTATION = gql`
  mutation bulkUpdateUserCardLock($input: ID) {
    bulkUpdateUserCardLock(input: $input) {
      success
    }
  }
`;

const genericMutation = (name: string) => gql(`mutation ${name}($input: ID) { ${name}(input: $input) { __typename } }`);

const cardNode = (
  id: string,
  {
    rank = 'C',
    modifier = 0,
    quantity = 1,
    locked = false,
    animated = false,
  }: { rank?: string; modifier?: number; quantity?: number; locked?: boolean; animated?: boolean } = {}
): RowNode => ({
  __typename: 'UserCard',
  userId: 'CARD:1',
  cardId: id,
  quantity,
  modifier,
  shard: modifier === 1,
  locked,
  card: { __typename: 'Card', id, slug: `slug-${id}`, rank, animated, explicit: false },
});

const edgeOf = (id: string, extra?: Parameters<typeof cardNode>[1]): Row => ({
  __typename: 'UserCardEdge',
  node: cardNode(id, extra),
});

const pageBody = (edges: Row[], endCursor: string | null, hasNextPage = endCursor !== null) => ({
  data: {
    userCards: {
      __typename: 'UserCardConnection',
      edges,
      pageInfo: { __typename: 'PageInfo', hasNextPage, endCursor },
    },
  },
});

const splitVariables = (extra: Variables = {}): Variables => ({
  userId: 'USER:1',
  after: null,
  orderField: 'CREATED_AT',
  orderDirection: 'DESC',
  rank: { include: [], exclude: ['F'] },
  modifier: { exclude: [1] },
  animated: false,
  ...extra,
});

const gridVariables = (extra: Variables = {}): Variables => ({
  userId: 'USER:1',
  after: null,
  orderField: 'CREATED_AT',
  orderDirection: 'DESC',
  modifier: { include: [0] },
  ...extra,
});

interface RecordedFetch {
  url: string;
  headers: Headers;
  body: { query: string; operationName: string; variables: Variables };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 15));

const edgesOf = (operationResult: OperationResult | undefined): Row[] =>
  (operationResult?.data as { userCards?: { edges?: Row[] } } | undefined)?.userCards?.edges ?? [];

const idsOf = (operationResult: OperationResult | undefined): string[] => edgesOf(operationResult).map((row) => String(row.node.card?.id));

const endCursorOf = (operationResult: OperationResult | undefined): string | null =>
  (operationResult?.data as { userCards?: { pageInfo?: { endCursor?: string | null } } } | undefined)?.userCards?.pageInfo?.endCursor ?? null;

const hasNextOf = (operationResult: OperationResult | undefined): boolean =>
  Boolean((operationResult?.data as { userCards?: { pageInfo?: { hasNextPage?: boolean } } } | undefined)?.userCards?.pageInfo?.hasNextPage);

function createHarness({
  onFetch,
  mutations = [],
  fetchOptions,
  seedSsr,
}: {
  onFetch: (request: RecordedFetch, attempt: number, signal?: AbortSignal | null) => Promise<Response> | Response;
  mutations?: Record<string, unknown>[];
  fetchOptions?: RequestInit | (() => RequestInit);
  seedSsr?: { variables: Variables; body: ReturnType<typeof pageBody> };
}) {
  const fetches: RecordedFetch[] = [];
  const siteQueries: Operation[] = [];
  const queuedMutations = [...mutations];
  let currentPath = '/forge/split';

  const siteBackend: Exchange = () => (operations$) =>
    pipe(
      operations$,
      filter((operation: Operation) => operation.kind !== 'teardown'),
      mergeMap((operation: Operation) => {
        if (operation.kind === 'mutation') {
          return fromArray([makeResult(operation, { data: queuedMutations.shift() ?? {} })]);
        }
        siteQueries.push(operation);
        if (seedSsr && operation.kind === 'query') {
          return fromArray([makeResult(operation, { data: seedSsr.body.data })]);
        }
        return fromArray([makeResult(operation, { data: { viewer: { id: 'USER:1' } } })]);
      })
    );

  const siteClient = new Client({
    url: GRAPHQL,
    fetchOptions,
    exchanges: [cacheExchange, siteBackend],
  });

  if (seedSsr) {
    siteClient.query(LIST_QUERY, seedSsr.variables).subscribe(() => undefined);
    siteQueries.length = 0;
  }

  const cache = createUserCardsCache({
    fetch: (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const rawBody = typeof init?.body === 'string' ? init.body : '{}';
      const body = JSON.parse(rawBody) as RecordedFetch['body'];
      const record: RecordedFetch = { url, headers: new Headers(init?.headers), body };
      fetches.push(record);
      return Promise.resolve(onFetch(record, fetches.length, init?.signal));
    },
    sleep: () => Promise.resolve(),
    random: () => 0,
    pathname: () => currentPath,
    readSiteCache: (operation): unknown => siteClient.readQuery(operation.query, operation.variables, { requestPolicy: 'cache-only' })?.data ?? null,
    isRedrive: () => false,
    debug: () => undefined,
  });

  const client = new Client({
    url: GRAPHQL,
    fetchOptions,
    exchanges: [cache.exchange, delegateExchange(siteClient)],
  });

  const watch = (variables: Variables, requestPolicy?: Operation['context']['requestPolicy']) => {
    const received: OperationResult[] = [];
    const subscription = pipe(
      client.query(LIST_QUERY, variables, requestPolicy ? { requestPolicy } : undefined),
      subscribe((entry: OperationResult) => void received.push(entry))
    );
    return { received, unsubscribe: () => subscription.unsubscribe() };
  };

  return {
    client,
    siteClient,
    cache,
    fetches,
    siteQueries,
    watch,
    setPath: (pathname: string) => {
      currentPath = pathname;
    },
  };
}

describe('cache cursors', () => {
  it('encodes, detects, and parses generation-stamped cursors', () => {
    const cursor = createCacheCursor(2, 5, 120);
    expect(isCacheCursor(cursor)).toBe(true);
    expect(parseCacheCursor(cursor)).toEqual({ resetGeneration: 2, revision: 5, offset: 120 });
    expect(isCacheCursor('server-cursor')).toBe(false);
    expect(parseCacheCursor('senkutools:cache:bad')).toBeNull();
  });
});

describe('createUserCardsCache', () => {
  it('intercepts fetchUserCards completely so siteClient graphcache never receives it, forwards auth headers, and formats __typename', async () => {
    const harness = createHarness({
      fetchOptions: () => ({ headers: { authorization: 'Bearer secret', 'app-version': '1.2.3' }, credentials: 'include' }),
      onFetch: () => new Response(JSON.stringify(pageBody([edgeOf('c1'), edgeOf('c2')], 'srv-1'))),
    });

    const viewer = await harness.client
      .query(
        gql`
          query fetchViewer {
            viewer {
              id
            }
          }
        `,
        {}
      )
      .toPromise();
    expect(viewer.data).toEqual({ viewer: { id: 'USER:1' } });
    expect(harness.siteQueries).toHaveLength(1);

    const view = harness.watch(splitVariables());
    await settle();

    expect(harness.siteQueries).toHaveLength(1);
    expect(harness.fetches).toHaveLength(1);
    expect(harness.fetches[0]?.headers.get('authorization')).toBe('Bearer secret');
    expect(harness.fetches[0]?.headers.get('app-version')).toBe('1.2.3');
    expect(harness.fetches[0]?.body.query).toContain('__typename');
    expect(harness.fetches[0]?.body.variables.after).toBeNull();
    expect(idsOf(view.received.at(-1))).toEqual(['c1', 'c2']);
    expect(isCacheCursor(endCursorOf(view.received.at(-1)))).toBe(true);
    view.unsubscribe();
  });

  it('seeds cold page 1 from siteClient SSR cache with 0 network requests before mutations, and stops seeding after mutations', async () => {
    const ssrVars = gridVariables();
    const harness = createHarness({
      seedSsr: { variables: ssrVars, body: pageBody([edgeOf('ssr-1'), edgeOf('ssr-2')], null, false) },
      mutations: [{ acceptCardTrade: { success: true } }],
      onFetch: () => new Response(JSON.stringify(pageBody([edgeOf('fresh-1')], null, false))),
    });

    const first = harness.watch(ssrVars);
    expect(harness.fetches).toHaveLength(0);
    expect(idsOf(first.received.at(-1))).toEqual(['ssr-1', 'ssr-2']);
    first.unsubscribe();

    await harness.client.mutation(genericMutation('acceptCardTrade'), {}).toPromise();
    expect(harness.fetches).toHaveLength(0);

    const reopened = harness.watch(ssrVars);
    await settle();
    expect(harness.fetches).toHaveLength(1);
    expect(idsOf(reopened.received.at(-1))).toEqual(['fresh-1']);
    reopened.unsubscribe();
  });

  it('handles repeated forges on a 150-card cached picker with 0 HTTP requests and chunks reopen into 60-card slices from RAM', async () => {
    const allEdges = Array.from({ length: 150 }, (_, index) => edgeOf(`card-${index}`, { rank: 'B', quantity: 2 }));
    const harness = createHarness({
      mutations: [
        {
          forgeCards: {
            userId: 'USER:1',
            removeUserCards: [{ cardId: 'card-0', modifier: 0 }],
            updateUserCards: [{ cardId: 'card-1', modifier: 0, quantity: 1 }],
            addUserCards: [cardNode('crafted-f', { rank: 'F' }), cardNode('crafted-a', { rank: 'A' })],
          },
        },
        {
          forgeCards: {
            userId: 'USER:1',
            removeUserCards: [{ cardId: 'crafted-a', modifier: 0 }],
            updateUserCards: [],
            addUserCards: [cardNode('crafted-s', { rank: 'S' })],
          },
        },
      ],
      onFetch: ({ body }) => {
        const after = body.variables.after as string | null;
        const start = after === null ? 0 : Number(after.replace('srv-', ''));
        const slice = allEdges.slice(start, start + 50);
        const next = start + 50 < allEdges.length ? `srv-${start + 50}` : null;
        return new Response(JSON.stringify(pageBody(slice, next)));
      },
    });

    const p1 = harness.watch(splitVariables());
    await settle();
    const p2 = harness.watch(splitVariables({ after: endCursorOf(p1.received.at(-1)) }));
    await settle();
    const p3 = harness.watch(splitVariables({ after: endCursorOf(p2.received.at(-1)) }));
    await settle();
    expect(harness.fetches).toHaveLength(3);
    expect(idsOf(p3.received.at(-1))).toHaveLength(150);
    expect(hasNextOf(p3.received.at(-1))).toBe(false);
    p1.unsubscribe();
    p2.unsubscribe();
    p3.unsubscribe();

    await harness.client.mutation(FORGE_MUTATION, { input: {} }).toPromise();
    await harness.client.mutation(FORGE_MUTATION, { input: {} }).toPromise();
    expect(harness.fetches).toHaveLength(3);
    expect(harness.siteQueries).toHaveLength(0);

    const reopen1 = harness.watch(splitVariables());
    expect(harness.fetches).toHaveLength(3);
    expect(idsOf(reopen1.received.at(-1))).toHaveLength(INITIAL_CACHED_ROW_COUNT);
    expect(idsOf(reopen1.received.at(-1))[0]).toBe('crafted-s');
    expect(idsOf(reopen1.received.at(-1))).not.toContain('crafted-f');
    expect(idsOf(reopen1.received.at(-1))).not.toContain('card-0');
    expect(edgesOf(reopen1.received.at(-1))[1]?.node.quantity).toBe(1);
    expect(hasNextOf(reopen1.received.at(-1))).toBe(true);

    const reopen2 = harness.watch(splitVariables({ after: endCursorOf(reopen1.received.at(-1)) }));
    expect(idsOf(reopen2.received.at(-1))).toHaveLength(INITIAL_CACHED_ROW_COUNT + CACHED_PAGE_STEP_COUNT);
    const reopen3 = harness.watch(splitVariables({ after: endCursorOf(reopen2.received.at(-1)) }));
    expect(idsOf(reopen3.received.at(-1))).toHaveLength(150);
    expect(hasNextOf(reopen3.received.at(-1))).toBe(false);
    expect(harness.fetches).toHaveLength(3);
    reopen1.unsubscribe();
    reopen2.unsubscribe();
    reopen3.unsubscribe();
  });

  it('pushes patched updates immediately to mounted queries with a bumped cursor revision on lock and forge', async () => {
    const harness = createHarness({
      mutations: [
        { bulkUpdateUserCardLock: { success: true } },
        {
          forgeCards: {
            userId: 'USER:1',
            removeUserCards: [{ cardId: 'c1', modifier: 0 }],
            updateUserCards: [],
            addUserCards: [cardNode('c3', { rank: 'B' })],
          },
        },
      ],
      onFetch: () => new Response(JSON.stringify(pageBody([edgeOf('c1'), edgeOf('c2')], 'srv-1'))),
    });

    const active = harness.watch(gridVariables());
    await settle();
    const initialCursor = endCursorOf(active.received.at(-1));

    await harness.client.mutation(LOCK_MUTATION, { input: { userId: 'USER:1', locked: true, cards: [{ cardId: 'c2', modifier: 0 }] } }).toPromise();
    expect(edgesOf(active.received.at(-1)).map((row) => row.node.locked)).toEqual([false, true]);
    expect(endCursorOf(active.received.at(-1))).not.toBe(initialCursor);

    const afterLockCursor = endCursorOf(active.received.at(-1));
    await harness.client.mutation(FORGE_MUTATION, { input: {} }).toPromise();
    expect(idsOf(active.received.at(-1))).toEqual(['c3', 'c2']);
    expect(endCursorOf(active.received.at(-1))).not.toBe(afterLockCursor);
    expect(harness.fetches).toHaveLength(1);
    active.unsubscribe();
  });

  it('evicts unjudgeable color-filtered lists lazily with 0 requests when closed and 1 request when mounted', async () => {
    let call = 0;
    const harness = createHarness({
      mutations: [{ forgeCards: { userId: 'USER:1', addUserCards: [cardNode('new-1', { rank: 'B' })], updateUserCards: [], removeUserCards: [] } }],
      onFetch: () => {
        call += 1;
        return new Response(JSON.stringify(pageBody([edgeOf(`page-${call}`)], null, false)));
      },
    });

    const closedVars = splitVariables({ color: { include: ['RED'] } });
    const mountedVars = splitVariables({ color: { include: ['BLUE'] } });
    const closed = harness.watch(closedVars);
    const mounted = harness.watch(mountedVars);
    await settle();
    closed.unsubscribe();
    expect(harness.fetches).toHaveLength(2);

    await harness.client.mutation(FORGE_MUTATION, { input: {} }).toPromise();
    await settle();
    expect(harness.fetches).toHaveLength(3);
    expect(harness.fetches[2]?.body.variables.color).toEqual({ include: ['BLUE'] });
    expect(idsOf(mounted.received.at(-1))).toEqual(['page-3']);
    mounted.unsubscribe();
  });

  it('evicts lists on restoreForge (scoped to userId), openCardPack, bulkChooseCardPackOpen, and claimCardDrop', async () => {
    for (const [name, payload] of [
      ['openCardPack', { openCardPack: { cards: [] } }],
      ['bulkChooseCardPackOpen', { bulkChooseCardPackOpen: { cards: [] } }],
      ['claimCardDrop', { claimCardDrop: { card: {} } }],
      ['restoreForge', { restoreForge: { userId: 'USER:1' } }],
    ] as const) {
      let version = 0;
      const harness = createHarness({
        mutations: [payload],
        onFetch: () => {
          version += 1;
          return new Response(JSON.stringify(pageBody([edgeOf(`v-${version}`)], null, false)));
        },
      });
      const user1 = harness.watch(gridVariables({ userId: 'USER:1' }));
      const user2 = harness.watch(gridVariables({ userId: 'USER:2' }));
      await settle();
      await harness.client.mutation(genericMutation(name), {}).toPromise();
      await settle();
      expect(idsOf(user1.received.at(-1))).not.toEqual(['v-1']);
      if (name === 'restoreForge') expect(idsOf(user2.received.at(-1))).toEqual(['v-2']);
      else expect(idsOf(user2.received.at(-1))).not.toEqual(['v-2']);
      user1.unsubscribe();
      user2.unsubscribe();
    }
  });

  it('falls back to previousServerEndCursor when a patched server cursor returns a GraphQL error', async () => {
    const harness = createHarness({
      mutations: [{ forgeCards: { userId: 'USER:1', removeUserCards: [{ cardId: 'c4', modifier: 0 }], updateUserCards: [], addUserCards: [] } }],
      onFetch: ({ body }) => {
        const after = body.variables.after as string | null;
        if (after === null) return new Response(JSON.stringify(pageBody([edgeOf('c1'), edgeOf('c2')], 'srv-1')));
        if (after === 'srv-1') {
          if (harness.fetches.length === 2) return new Response(JSON.stringify(pageBody([edgeOf('c3'), edgeOf('c4')], 'srv-2')));
          return new Response(JSON.stringify(pageBody([edgeOf('c3'), edgeOf('c5'), edgeOf('c6')], null, false)));
        }
        return new Response(JSON.stringify({ errors: [{ message: 'invalid cursor' }] }));
      },
    });

    const p1 = harness.watch(gridVariables());
    await settle();
    const p2 = harness.watch(gridVariables({ after: endCursorOf(p1.received.at(-1)) }));
    await settle();
    await harness.client.mutation(FORGE_MUTATION, { input: {} }).toPromise();

    const p3 = harness.watch(gridVariables({ after: endCursorOf(p2.received.at(-1)) }));
    await settle();
    expect(harness.fetches.map((entry) => entry.body.variables.after)).toEqual([null, 'srv-1', 'srv-2', 'srv-1']);
    expect(idsOf(p3.received.at(-1))).toEqual(['c1', 'c2', 'c3', 'c5', 'c6']);
    p1.unsubscribe();
    p2.unsubscribe();
    p3.unsubscribe();
  });

  it('never leaks a private cache cursor to the server when cache is empty or evicted', async () => {
    const harness = createHarness({
      onFetch: () => new Response(JSON.stringify(pageBody([edgeOf('c1')], null, false))),
    });
    const stale = harness.watch(gridVariables({ after: createCacheCursor(99, 0, 120) }));
    await settle();
    expect(harness.fetches[0]?.body.variables.after).toBeNull();
    stale.unsubscribe();
  });

  it('retries transient HTTP 503 responses and recovers cleanly', async () => {
    let attempts = 0;
    const harness = createHarness({
      onFetch: () => {
        attempts += 1;
        if (attempts === 1) return new Response('unavailable', { status: 503 });
        return new Response(JSON.stringify(pageBody([edgeOf('ok')], null, false)));
      },
    });
    const view = harness.watch(gridVariables());
    await settle();
    expect(attempts).toBe(2);
    expect(idsOf(view.received.at(-1))).toEqual(['ok']);
    view.unsubscribe();
  });

  it('re-fetches an active query if forge succeeds while page 1 is still in flight', async () => {
    const pendingFirst: { resolve: ((reply: Response) => void) | null } = { resolve: null };
    const harness = createHarness({
      mutations: [{ forgeCards: { userId: 'USER:1', addUserCards: [cardNode('after-forge')], updateUserCards: [], removeUserCards: [] } }],
      onFetch: (_request, attempt) => {
        if (attempt === 1) {
          return new Promise<Response>((resolve) => {
            pendingFirst.resolve = resolve;
          });
        }
        return new Response(JSON.stringify(pageBody([edgeOf('after-forge')], null, false)));
      },
    });

    const view = harness.watch(gridVariables());
    await harness.client.mutation(FORGE_MUTATION, { input: {} }).toPromise();
    pendingFirst.resolve?.(new Response(JSON.stringify(pageBody([edgeOf('stale-before-forge')], null, false))));
    await settle();
    expect(harness.fetches).toHaveLength(2);
    expect(idsOf(view.received.at(-1))).toEqual(['after-forge']);
    view.unsubscribe();
  });

  it('prunes oldest idle families beyond MAX_CACHED_FAMILIES', async () => {
    const harness = createHarness({
      onFetch: ({ body }) => new Response(JSON.stringify(pageBody([edgeOf(String(body.variables.userId))], null, false))),
    });
    for (let index = 0; index <= MAX_CACHED_FAMILIES; index++) {
      const sub = harness.watch(gridVariables({ userId: `USER:${index}` }));
      await settle();
      sub.unsubscribe();
    }
    expect(harness.fetches).toHaveLength(MAX_CACHED_FAMILIES + 1);
    const oldest = harness.watch(gridVariables({ userId: 'USER:0' }));
    await settle();
    expect(harness.fetches).toHaveLength(MAX_CACHED_FAMILIES + 2);
    oldest.unsubscribe();
  });

  it('refreshes only matching scope and route and stores or reads complete lists for picker reuse', async () => {
    let count = 0;
    const harness = createHarness({
      onFetch: () => {
        count += 1;
        return new Response(JSON.stringify(pageBody([edgeOf(`r-${count}`)], 'srv-1')));
      },
    });
    const grid = harness.watch(gridVariables());
    const picker = harness.watch(splitVariables());
    await settle();
    const beforeCursor = endCursorOf(grid.received.at(-1));
    expect(harness.cache.completeListOf(splitVariables())).toBeNull();

    harness.cache.storeCompleteList(splitVariables(), '/forge/split', {
      rows: [edgeOf('full-1'), edgeOf('full-2')],
      connectionType: 'UserCardConnection',
      pageInfoType: 'PageInfo',
    });
    expect(harness.cache.completeListOf(splitVariables())?.rows).toHaveLength(2);

    expect(await harness.cache.refreshScope('grid', '/other-route')).toBe('nothing');
    expect(await harness.cache.refreshScope('grid', '/forge/split')).toBe('done');
    expect(endCursorOf(grid.received.at(-1))).not.toBe(beforeCursor);
    expect(harness.cache.completeListOf(splitVariables())?.rows).toHaveLength(2);

    expect(await harness.cache.refreshScope('picker', '/forge/split')).toBe('done');
    expect(harness.cache.completeListOf(splitVariables())).toBeNull();
    grid.unsubscribe();
    picker.unsubscribe();
  });
});
