import { describe, expect, it } from 'vitest';

import { Window } from 'happy-dom';
import { Client, cacheExchange, gql, makeErrorResult, makeResult, type Exchange, type Operation, type OperationResult } from '@urql/core';
import { filter, fromArray, mergeMap, pipe, subscribe } from 'wonka';

import { installInventoryGuard } from '../utils/inventory/inventory-guard';
import { LIST_OPERATION, type Variables } from '../utils/inventory/list-families';
import type { Row, RowNode } from '../utils/inventory/list-crawl';
import { createPrivateCursor, hasPrivateCursor } from '../utils/inventory/view-cursor';
import { delegateExchange } from '../utils/shared/delegate-exchange';
import type { ListScope } from '../utils/shared/list-scope';
import {
  LIST_VIEW_ATTRIBUTE,
  LIST_VIEW_PROTOCOL,
  listOrderSignal,
  listRowsSignal,
  listStateSignal,
  listViewSignal,
  type ListOrder,
  type ListRows,
  type ListState,
  type ScopedRows,
  type ViewSort,
} from '../utils/shared/list-signal';
import { GUARD_ATTRIBUTE, GUARD_READY, refreshRequestSignal, refreshResultSignal, type RefreshResult } from '../utils/shared/refresh-signal';
import { pageFrom } from './helpers/two-ended-list';

const GRAPHQL = 'https://api.senkuro.me/graphql';

const LIST = gql`
  query fetchUserCards($after: String, $userId: ID!, $orderField: UserCardOrderField, $orderDirection: OrderDirection) {
    userCards(first: 2, after: $after, userId: $userId, orderBy: { field: $orderField, direction: $orderDirection }) {
      edges {
        node {
          quantity
          modifier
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

const mutationDocument = (name: string) => gql(`mutation ${name}($input: ID) { ${name}(input: $input) { success } }`);

const splitPicker = (userId: string, extra: Variables = {}): Variables => ({
  userId,
  after: null,
  orderField: 'CREATED_AT',
  orderDirection: 'DESC',
  rank: { include: [], exclude: ['F'] },
  modifier: { exclude: [1] },
  animated: false,
  ...extra,
});

const cardsGrid = (userId: string, extra: Variables = {}): Variables => ({
  userId,
  after: null,
  modifier: { include: [0] },
  orderField: 'CREATED_AT',
  orderDirection: 'DESC',
  ...extra,
});

const nodeOf = (slug: string, rank = 'C', modifier = 0): RowNode => ({
  __typename: 'UserCard',
  quantity: 1,
  modifier,
  locked: false,
  card: { __typename: 'Card', id: `id-${slug}`, slug, rank, animated: false, explicit: false },
});

const edgeOf = (slug: string, rank = 'C', modifier = 0): Row => ({
  __typename: 'UserCardEdge',
  node: nodeOf(slug, rank, modifier),
});

const pageReply = (edges: Row[], endCursor: string | null = null, hasNextPage = endCursor !== null) => ({
  data: {
    userCards: {
      __typename: 'UserCardConnection',
      edges,
      pageInfo: { __typename: 'PageInfo', hasNextPage, endCursor },
    },
  },
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 25));

const until = async (done: () => boolean) => {
  for (let pass = 0; pass < 200 && !done(); pass++) await settle();
};

interface SiteMutation {
  name: string;
  data?: Record<string, unknown> | null;
  error?: Error;
}

interface ParsedRequest {
  operationName: string;
  variables: Variables;
}

interface RigOptions {
  mounted?: boolean;
  mutations?: SiteMutation[];
  slow?: boolean;
  onFetch?: (body: string, parsed: ParsedRequest, attempt: number) => unknown;
  seedSsr?: { variables: Variables; edges: Row[] };
}

const slugsOf = (operationResult: OperationResult | undefined): string[] =>
  ((operationResult?.data as { userCards?: { edges?: Row[] } } | undefined)?.userCards?.edges ?? []).map((row) => String(row.node.card?.slug));

const rig = ({ mounted = true, mutations = [], slow = false, onFetch, seedSsr }: RigOptions = {}) => {
  const win = new Window({ url: 'https://senkuro.me/forge/split' });
  win.document.body.innerHTML = '<div id="app"></div>';
  const siteQueries: Variables[] = [];
  const log: string[] = [];
  const pending = [...mutations];
  const fetched: string[] = [];
  const fetchedRequests: ParsedRequest[] = [];
  const fetchedUrls: string[] = [];

  win.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? init.body : '';
    const parsed = JSON.parse(body || '{}') as ParsedRequest;
    fetched.push(body);
    fetchedRequests.push(parsed);
    fetchedUrls.push(typeof url === 'string' ? url : url instanceof URL ? url.href : url.url);
    const rawUserId = parsed.variables?.userId;
    const userLabel = typeof rawUserId === 'string' ? rawUserId : '';
    log.push(`start ${userLabel}`);
    if (slow) await new Promise((resolve) => setTimeout(resolve, 15));
    log.push(`end ${userLabel}`);
    const custom = onFetch ? onFetch(body, parsed, fetched.length) : pageReply([edgeOf('c1')]);
    return custom instanceof Response ? custom : new Response(JSON.stringify(custom));
  }) as unknown as typeof win.fetch;

  const nextMutationResult = (operation: Operation): OperationResult => {
    const next = pending.shift();
    return next?.error ? makeErrorResult(operation, next.error) : makeResult(operation, { data: next?.data ?? null });
  };

  const site: Exchange = () => (operations$) =>
    pipe(
      operations$,
      filter((operation: Operation) => operation.kind !== 'teardown'),
      mergeMap((operation: Operation) => {
        if (operation.kind === 'mutation') return fromArray([nextMutationResult(operation)]);
        siteQueries.push(operation.variables as Variables);
        if (seedSsr && operation.kind === 'query') return fromArray([makeResult(operation, { data: pageReply(seedSsr.edges).data })]);
        return fromArray([makeResult(operation, { data: { viewer: { id: 'USER:1' } } })]);
      })
    );

  const siteClient = new Client({ url: GRAPHQL, exchanges: [cacheExchange, site] });
  if (seedSsr) {
    siteClient.query(LIST, seedSsr.variables).subscribe(() => undefined);
    siteQueries.length = 0;
  }

  const guard = installInventoryGuard(win as unknown as Parameters<typeof installInventoryGuard>[0]);
  const client = new Client({ url: GRAPHQL, exchanges: [...guard.exchanges, delegateExchange(siteClient)] });
  const mount = () => guard.attach(client, siteClient);
  if (mounted) mount();

  const states: ListState[] = [];
  const rows: ListRows[] = [];
  const scopedRows: ScopedRows[] = [];
  win.document.addEventListener(listStateSignal.name, (event) => {
    const scopedState = listStateSignal.read(event as unknown as Event);
    if (scopedState) states.push({ name: scopedState.name, loaded: scopedState.loaded, total: scopedState.total });
  });
  win.document.addEventListener(listRowsSignal.name, (event) => {
    const scoped = listRowsSignal.read(event as unknown as Event);
    if (scoped) {
      rows.push({ viewId: scoped.viewId, head: scoped.head, tail: scoped.tail, isWhole: scoped.isWhole });
      scopedRows.push(scoped);
    }
  });

  const watchList = (variables: Variables) => {
    const results: OperationResult[] = [];
    const subscription = pipe(
      client.query(LIST, variables),
      subscribe((entry: OperationResult) => void results.push(entry))
    );
    return Object.assign(results, { unsubscribe: () => subscription.unsubscribe() });
  };

  const browse = (variables: Variables) => watchList(variables);
  const mutate = (name: string, variables: Variables = {}) => client.mutation(mutationDocument(name), variables).toPromise();

  const refreshed: RefreshResult[] = [];
  win.document.addEventListener(refreshResultSignal.name, (event) => {
    const entry = refreshResultSignal.read(event as unknown as Event);
    if (entry) refreshed.push(entry);
  });

  const sendRefreshDetail = (detail: string) => win.document.dispatchEvent(new win.CustomEvent(refreshRequestSignal.name, { detail } as never));
  const requestRefresh = (scope: ListScope) => sendRefreshDetail(refreshRequestSignal.encode({ scope }));
  const send = (name: string, detail: string) => win.document.dispatchEvent(new win.CustomEvent(name, { detail: detail as unknown as object }));

  const rawDetails: Record<string, string[]> = {};
  for (const name of [listStateSignal.name, listRowsSignal.name, refreshResultSignal.name]) {
    win.document.addEventListener(name, (event) => (rawDetails[name] ??= []).push(String((event as unknown as CustomEvent<unknown>).detail)));
  }

  const switchView = (isOn: boolean, scope: ListScope = 'grid', sort: ViewSort = 'price') =>
    send(listViewSignal.name, listViewSignal.encode({ scope, isOn, sort }));
  const order = (sent: Omit<ListOrder, 'isContinued'> & Partial<ListOrder>, scope: ListScope = 'grid') =>
    send(listOrderSignal.name, listOrderSignal.encode({ scope, isContinued: false, ...sent }));

  const listFetches = () => fetchedRequests.filter((entry) => entry.operationName === LIST_OPERATION);
  const crawlFetches = () => fetchedRequests.filter((entry) => entry.operationName === 'senkutoolsPriceRows');

  return {
    win,
    client,
    siteQueries,
    rawDetails,
    send,
    log,
    fetched,
    fetchedRequests,
    fetchedUrls,
    listFetches,
    crawlFetches,
    states,
    rows,
    scopedRows,
    refreshed,
    requestRefresh,
    sendRefreshDetail,
    switchView,
    order,
    mount,
    browse,
    watchList,
    mutate,
  };
};

describe('installInventoryGuard', () => {
  it('leaves other requests delegated to the site client and keeps fetchUserCards out of siteClient', async () => {
    const { win, client, browse, siteQueries, listFetches } = rig();
    expect((await client.query(gql('query fetchViewer { viewer { id } }'), {}).toPromise()).data).toEqual({ viewer: { id: 'USER:1' } });
    browse(cardsGrid('USER:1'));
    await settle();
    expect(siteQueries).toHaveLength(1);
    expect(listFetches()).toHaveLength(1);
    await win.happyDOM.close();
  });

  it('seeds SSR page 1 from siteClient with zero network requests on swap', async () => {
    const grid = cardsGrid('USER:1');
    const { win, watchList, listFetches } = rig({ seedSsr: { variables: grid, edges: [edgeOf('ssr-a'), edgeOf('ssr-b')] } });
    const results = watchList(grid);
    expect(listFetches()).toHaveLength(0);
    expect(slugsOf(results.at(-1))).toEqual(['ssr-a', 'ssr-b']);
    await win.happyDOM.close();
  });

  it('patches cached picker and grid in memory on forgeCards without re-fetching, excluding filtered ranks', async () => {
    const { win, watchList, mutate, listFetches } = rig({
      mutations: [
        {
          name: 'forgeCards',
          data: {
            forgeCards: {
              userId: 'USER:1',
              removeUserCards: [{ cardId: 'id-old', modifier: 0 }],
              updateUserCards: [],
              addUserCards: [nodeOf('drop-f', 'F'), nodeOf('drop-b', 'B')],
            },
          },
        },
      ],
      onFetch: () => pageReply([edgeOf('old'), edgeOf('kept')]),
    });
    const picker = watchList(splitPicker('USER:1'));
    const grid = watchList(cardsGrid('USER:1'));
    await settle();
    expect(listFetches()).toHaveLength(2);

    await mutate('forgeCards');
    await settle();
    expect(listFetches()).toHaveLength(2);
    expect(slugsOf(picker.at(-1))).toEqual(['drop-b', 'kept']);
    expect(slugsOf(grid.at(-1))).toEqual(['drop-f', 'drop-b', 'kept']);
    await win.happyDOM.close();
  });

  it('re-fetches only active mounted lists after an accepted trade and leaves closed lists evicted with zero eager requests', async () => {
    let counter = 0;
    const { win, watchList, mutate, listFetches } = rig({
      mutations: [{ name: 'acceptCardTrade', data: { acceptCardTrade: { success: true } } }],
      onFetch: () => {
        counter += 1;
        return pageReply([edgeOf(`v${counter}`)]);
      },
    });
    const active = watchList(cardsGrid('USER:1'));
    const closed = watchList(splitPicker('USER:2'));
    await settle();
    closed.unsubscribe();
    expect(listFetches()).toHaveLength(2);

    await mutate('acceptCardTrade');
    await settle();
    expect(listFetches()).toHaveLength(3);
    expect(listFetches()[2]?.variables.userId).toBe('USER:1');
    expect(slugsOf(active.at(-1))).toEqual(['v3']);
    await win.happyDOM.close();
  });

  it('does nothing when a trade offer acceptance failed', async () => {
    const { win, browse, mutate, listFetches } = rig({
      mutations: [{ name: 'acceptCardOffer', data: { acceptCardOffer: { success: false } } }],
    });
    browse(cardsGrid('USER:1'));
    await settle();
    await mutate('acceptCardOffer');
    await settle();
    expect(listFetches()).toHaveLength(1);
    await win.happyDOM.close();
  });

  describe('refreshing the open lists on request', () => {
    it('marks the document ready once the swap has handed it the clients, and not before', async () => {
      const { win, mount } = rig({ mounted: false });
      expect(win.document.documentElement.getAttribute(GUARD_ATTRIBUTE)).toBeNull();
      expect(win.document.documentElement.getAttribute(LIST_VIEW_ATTRIBUTE)).toBeNull();
      mount();
      expect(win.document.documentElement.getAttribute(GUARD_ATTRIBUTE)).toBe(GUARD_READY);
      expect(win.document.documentElement.getAttribute(LIST_VIEW_ATTRIBUTE)).toBe(String(LIST_VIEW_PROTOCOL));
      await win.happyDOM.close();
    });

    it('re-fetches only page 1 of active grid lists of this route and leaves pickers alone', async () => {
      const { win, browse, requestRefresh, refreshed, listFetches } = rig();
      browse(cardsGrid('USER:1'));
      browse(splitPicker('USER:1'));
      await settle();
      requestRefresh('grid');
      await settle();
      expect(listFetches()).toHaveLength(3);
      expect(listFetches()[2]?.variables).toEqual(cardsGrid('USER:1'));
      expect(refreshed).toEqual([{ scope: 'grid', outcome: 'done' }]);
      await win.happyDOM.close();
    });

    it('says there is nothing to refresh when the route holds no list of that scope or before attach', async () => {
      const unmounted = rig({ mounted: false });
      unmounted.requestRefresh('picker');
      await settle();
      expect(unmounted.refreshed).toEqual([{ scope: 'picker', outcome: 'nothing' }]);
      await unmounted.win.happyDOM.close();

      const { win, browse, requestRefresh, refreshed, listFetches } = rig();
      browse(splitPicker('USER:1'));
      await settle();
      requestRefresh('grid');
      browse(cardsGrid('USER:1'));
      await settle();
      win.happyDOM.setURL('https://senkuro.me/users/other/cards');
      requestRefresh('grid');
      await settle();
      expect(refreshed).toEqual([
        { scope: 'grid', outcome: 'nothing' },
        { scope: 'grid', outcome: 'nothing' },
      ]);
      expect(listFetches()).toHaveLength(2);
      await win.happyDOM.close();
    });

    it('reports failed when a manual refresh fetch errors', async () => {
      let attempt = 0;
      const { win, browse, requestRefresh, refreshed } = rig({
        onFetch: () => {
          attempt += 1;
          if (attempt > 1) return new Response('nope', { status: 403 });
          return pageReply([edgeOf('c1')]);
        },
      });
      browse(cardsGrid('USER:1'));
      await settle();
      requestRefresh('grid');
      await settle();
      expect(refreshed).toEqual([{ scope: 'grid', outcome: 'failed' }]);
      await win.happyDOM.close();
    });

    it('queues concurrent manual refresh requests one behind the other', async () => {
      const { win, browse, requestRefresh, refreshed, log } = rig({ slow: true });
      browse(cardsGrid('USER:1'));
      await until(() => log.length === 2);
      log.length = 0;
      requestRefresh('grid');
      requestRefresh('grid');
      await until(() => refreshed.length === 2);
      expect(log).toEqual(['start USER:1', 'end USER:1', 'start USER:1', 'end USER:1']);
      await win.happyDOM.close();
    });

    it('ignores malformed refresh requests', async () => {
      const { win, browse, sendRefreshDetail, refreshed, listFetches } = rig();
      browse(cardsGrid('USER:1'));
      await settle();
      sendRefreshDetail('junk');
      sendRefreshDetail(JSON.stringify({ scope: 'all' }));
      await settle();
      expect(refreshed).toEqual([]);
      expect(listFetches()).toHaveLength(1);
      await win.happyDOM.close();
    });
  });

  describe('the price view', () => {
    const grid = cardsGrid('USER:1');
    const picker = splitPicker('USER:1', { modifier: { exclude: [] } });
    const crawlPages = (_body: string, parsed: ParsedRequest) => {
      if (parsed.operationName !== 'senkutoolsPriceRows') return pageReply([edgeOf('real')], 'srv-1');
      const endOf = (after: unknown, end: 'head' | 'tail') => {
        const page = pageFrom(['a', 'b', 'c', 'd'], after as string | null, end, 1);
        const pageInfo = { __typename: 'PageInfo', hasNextPage: page.hasNextPage, endCursor: page.endCursor };
        return { __typename: 'UserCardConnection', totalCount: page.totalCount, edges: page.rows.map((slug) => edgeOf(slug)), pageInfo };
      };
      return { data: { head: endOf(parsed.variables.after, 'head'), tail: endOf(parsed.variables.tailAfter, 'tail') } };
    };
    const reversed = { viewId: 1, revision: 1, descending: [-1, -2, 1, 0], ascending: [0, 1, -2, -1] };
    const isRead = (sent: ListRows[]) => sent.at(-1)?.isWhole === true;
    const slugsRead = (sent: ListRows[]) => {
      const { viewId } = sent.at(-1) ?? {};
      const parts = sent.filter((rows) => rows.viewId === viewId);
      const tail = parts.flatMap((rows) => rows.tail).reverse();
      return [...parts.flatMap((rows) => rows.head), ...tail].map(({ slug }) => slug);
    };

    it('reuses cached complete picker list across modal close, forge, and reopen with zero extra HTTP requests, and re-crawls after manual refresh', async () => {
      const { win, watchList, switchView, order, mutate, scopedRows, requestRefresh, crawlFetches, listFetches } = rig({
        onFetch: crawlPages,
        mutations: [
          {
            name: 'forgeCards',
            data: {
              forgeCards: {
                userId: 'USER:1',
                removeUserCards: [{ cardId: 'id-a', modifier: 0 }],
                updateUserCards: [],
                addUserCards: [nodeOf('crafted', 'A')],
              },
            },
          },
        ],
      });
      const firstOpen = watchList(picker);
      await settle();
      switchView(true, 'picker');
      await until(() => isRead(scopedRows));
      expect(crawlFetches()).toHaveLength(2);
      order({ ...reversed, viewId: scopedRows[0]!.viewId }, 'picker');
      await settle();

      switchView(false, 'picker');
      firstOpen.unsubscribe();
      await settle();
      await mutate('forgeCards');

      const secondOpen = watchList(picker);
      expect(listFetches()).toHaveLength(1);
      const readBefore = scopedRows.length;
      switchView(true, 'picker');
      expect(scopedRows).toHaveLength(readBefore + 1);
      expect(crawlFetches()).toHaveLength(2);
      expect(slugsRead(scopedRows)).toEqual(['crafted', 'b', 'c', 'd']);
      order({ viewId: scopedRows.at(-1)!.viewId, revision: 1, descending: [0, 1, 2, 3], ascending: [3, 2, 1, 0] }, 'picker');
      await settle();
      expect(slugsOf(secondOpen.at(-1))).toEqual(['crafted', 'b']);

      requestRefresh('picker');
      await until(() => scopedRows.length === readBefore + 3);
      expect(crawlFetches()).toHaveLength(4);
      secondOpen.unsubscribe();
      await win.happyDOM.close();
    });

    it('says it is unavailable when no list was asked for, or before the swap handed it the clients', async () => {
      const first = rig();
      first.switchView(true);
      expect(first.states).toEqual([{ name: 'unavailable', loaded: 0, total: null }]);
      const second = rig({ onFetch: crawlPages, mounted: false });
      second.browse(grid);
      second.switchView(true);
      expect(second.states).toEqual([{ name: 'unavailable', loaded: 0, total: null }]);
      await first.win.happyDOM.close();
      await second.win.happyDOM.close();
    });

    it('crawls the list, hands over the slugs, answers the grid itself, and gives the site the whole list without another request on stop', async () => {
      const { win, watchList, switchView, order, rows, states, fetchedUrls, crawlFetches, listFetches } = rig({ onFetch: crawlPages });
      const results = watchList(grid);
      await settle();
      expect(listFetches()).toHaveLength(1);
      switchView(true);
      await until(() => isRead(rows));
      expect(crawlFetches()).toHaveLength(2);
      expect(fetchedUrls.every((url) => url === GRAPHQL)).toBe(true);
      expect(slugsRead(rows)).toEqual(['a', 'b', 'c', 'd']);
      expect(states.at(-1)).toEqual({ name: 'loading', loaded: 4, total: 4 });

      order(reversed);
      await settle();
      expect(slugsOf(results.at(-1))).toEqual(['d', 'c']);
      expect((results.at(-1)?.data as { userCards: { pageInfo: { endCursor: string } } }).userCards.pageInfo.endCursor).toBe(createPrivateCursor(1, 2));

      switchView(false);
      await settle();
      expect(listFetches()).toHaveLength(1);
      expect(slugsOf(results.at(-1))).toEqual(['a', 'b', 'c', 'd']);
      expect(listFetches().some((entry) => hasPrivateCursor(entry.variables.after))).toBe(false);
      await win.happyDOM.close();
    });

    it('publishes cross-world events with scope first', async () => {
      const { win, browse, switchView, requestRefresh, rawDetails, rows } = rig({ onFetch: crawlPages });
      browse(grid);
      await settle();
      switchView(true);
      await until(() => isRead(rows));
      requestRefresh('picker');
      await settle();
      expect(rawDetails[listStateSignal.name]?.[0]).toMatch(/^\{"scope":"grid","name":"[a-z]+","loaded":\d+,"total":(\d+|null)\}$/);
      expect(rawDetails[listRowsSignal.name]?.[0]).toMatch(/^\{"scope":"grid","viewId":\d+,"head":\[.*\],"tail":\[.*\],"isWhole":(true|false)\}$/);
      expect(rawDetails[refreshResultSignal.name]?.at(-1)).toMatch(/^\{"scope":"picker","outcome":"[a-z]+"\}$/);
      await win.happyDOM.close();
    });

    it('shows a lock in the served price view immediately without network requests', async () => {
      const lock = { input: { userId: 'USER:1', cards: [{ cardId: 'id-b', modifier: 0 }], locked: true } };
      const { win, watchList, switchView, order, mutate, rows, fetched } = rig({
        onFetch: crawlPages,
        mutations: [{ name: 'bulkUpdateUserCardLock', data: { bulkUpdateUserCardLock: { success: true } } }],
      });
      watchList(grid);
      await settle();
      switchView(true);
      await until(() => isRead(rows));
      order(reversed);
      await settle();
      const later = watchList({ ...grid, after: createPrivateCursor(1, 2) });
      const fetchedBefore = fetched.length;
      await mutate('bulkUpdateUserCardLock', lock);
      expect(rows.at(-1)?.head.map(({ isLocked }) => isLocked)).toEqual([false, true, false, false]);
      order({ viewId: rows.at(-1)!.viewId, revision: 1, descending: [3, 2, 1, 0], ascending: [0, 1, 2, 3], isContinued: true });
      await settle();
      const rowsShown = (later.at(-1)?.data as { userCards: { edges: Row[] } }).userCards.edges;
      expect(rowsShown.map((row) => [row.node.card?.slug, row.node.locked])).toEqual([
        ['d', false],
        ['c', false],
        ['b', true],
        ['a', false],
      ]);
      expect(fetched).toHaveLength(fetchedBefore);
      await win.happyDOM.close();
    });

    it('never sends a private price cursor to the server when nobody serves it', async () => {
      const { win, browse, listFetches } = rig();
      browse({ ...grid, after: createPrivateCursor(4, 2) });
      await settle();
      expect(listFetches()[0]?.variables.after).toBeNull();
      await win.happyDOM.close();
    });
  });

  it('keeps the site working before the swap handed it the clients', async () => {
    const { win, client } = rig({ mounted: false });
    expect((await client.query(gql('query fetchViewer { viewer { id } }'), {}).toPromise()).data).toEqual({ viewer: { id: 'USER:1' } });
    await win.happyDOM.close();
  });
});
