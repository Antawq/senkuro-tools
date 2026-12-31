import { describe, expect, it } from 'vitest';

import { Client, gql, makeErrorResult, makeResult, type Operation, type OperationResult } from '@urql/core';

import type { Variables } from '../utils/inventory/list-families';
import type { Row } from '../utils/inventory/list-crawl';
import { createPrivateCursor } from '../utils/inventory/view-cursor';
import { createListView, createViewCounters, type PageAnswer, type ViewHost, type ViewPart } from '../utils/inventory/list-view';
import type { ListScope } from '../utils/shared/list-scope';
import type { ListRows, ListState } from '../utils/shared/list-signal';

const LIST = gql`
  query fetchUserCards($userId: ID!, $after: String) {
    userCards(first: 2, userId: $userId, after: $after) {
      edges {
        node {
          modifier
        }
      }
    }
  }
`;

const operations = new Client({ url: 'https://api.senkuro.me/graphql', exchanges: [] });

const gridVariables = (extra: Variables = {}): Variables => ({
  userId: 'USER:1',
  orderField: 'CREATED_AT',
  orderDirection: 'DESC',
  rank: { include: [] },
  modifier: { include: [0] },
  after: null,
  ...extra,
});

const pickerOf = (variables: Variables): Variables =>
  Object.fromEntries(Object.entries(variables).filter(([name]) => name !== 'orderField' && name !== 'orderDirection'));

const listOperation = (variables: Variables, key = 7): Operation =>
  operations.createRequestOperation('query', { key, query: LIST, variables }, { suspense: true });

const mutationOf = (name: string, variables: Variables, data: Record<string, unknown> | null, error?: Error): OperationResult => {
  const operation = operations.createRequestOperation('mutation', {
    key: 1,
    query: gql(`mutation ${name}($input: ID) { ${name}(input: $input) { success } }`),
    variables,
  });
  return error ? makeErrorResult(operation, error) : makeResult(operation, { data });
};

const rowOf = (slug: string, modifier = 0, locked = false): Row => ({ node: { modifier, locked, card: { id: `id-${slug}`, slug } } });

const partOf = (head: string[], tail: string[] = [], isWhole = false): ViewPart => ({
  head: head.map((slug) => rowOf(slug)),
  tail: tail.map((slug) => rowOf(slug)),
  loaded: head.length + tail.length,
  total: 100,
  isWhole,
  connectionType: 'ConnectionOfCards',
  pageInfoType: 'PageInfoOfCards',
  pageSize: 2,
});

const listOf = (slugs: string[]): ViewPart => ({ ...partOf(slugs, [], true), total: slugs.length });

const slugsIn = (rows: ListRows | undefined): (string | null)[] => (rows ? [...rows.head, ...[...rows.tail].reverse()].map(({ slug }) => slug) : []);

const SLUGS = ['a', 'b', 'c', 'd', 'e'];
const DESCENDING = [2, 0, 4, 1, 3];
const ASCENDING = [3, 1, 4, 0, 2];

interface Crawl {
  operation: Operation;
  take: (part: ViewPart) => void;
  signal: AbortSignal;
  finish: (list: ViewPart | null) => void;
  fail: () => void;
}

const rig = ({ isReady = true, scope = 'grid' }: { isReady?: boolean; scope?: ListScope } = {}) => {
  const states: ListState[] = [];
  const rows: ListRows[] = [];
  const redrives: Operation[] = [];
  const crawls: Crawl[] = [];
  const host: ViewHost = {
    isReady: () => isReady,
    crawl: (operation, take, signal) =>
      new Promise((resolve, reject) => {
        const finish = (list: ViewPart | null): void => {
          if (list) take(list);
          resolve(list !== null);
        };
        crawls.push({ operation, take, signal, finish, fail: () => reject(new Error('crawl failed')) });
      }),
    redrive: (operation) => void redrives.push(operation),
    publishState: (state) => void states.push(state),
    publishRows: (sent) => void rows.push(sent),
    debug: () => undefined,
  };
  return { view: createListView(host, { scope, counters: createViewCounters() }), states, rows, redrives, crawls };
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const crawled = async (slugs = SLUGS) => {
  const harness = rig();
  harness.view.watch(listOperation(gridVariables()));
  harness.view.start('price');
  harness.crawls[0]?.finish(listOf(slugs));
  await settle();
  return harness;
};

const served = async (variables: Variables = gridVariables()) => {
  const harness = rig();
  harness.view.watch(listOperation(variables));
  harness.view.start('price');
  harness.crawls[0]?.finish(listOf(SLUGS));
  await settle();
  harness.view.receiveOrder({ viewId: harness.rows[0]?.viewId ?? -1, revision: 1, isContinued: false, descending: DESCENDING, ascending: ASCENDING });
  return harness;
};

const slugsOf = (answer: PageAnswer | null): string[] => (answer?.userCards.edges ?? []).map((row) => String(row.node.card?.slug));

const lockedOf = (answer: PageAnswer | null): unknown[] => (answer?.userCards.edges ?? []).map((row) => row.node.locked);

const change = (harness: Awaited<ReturnType<typeof served>>, mutation: OperationResult): void => {
  const sentCount = harness.rows.length;
  harness.view.handleMutation(mutation);
  const sent = harness.rows[sentCount];
  if (sent) harness.view.receiveOrder({ viewId: sent.viewId, revision: 1, isContinued: true, descending: DESCENDING, ascending: ASCENDING });
};

const forged = (): OperationResult => mutationOf('forgeCards', { input: {} }, { forgeCards: { userId: 'USER:1' } });

const accepted = (name = 'acceptCardTrade', success = true): OperationResult => mutationOf(name, {}, { [name]: { success } });

const locked = (cards: { cardId: string; modifier: number }[], isLocked = true, userId = 'USER:1'): OperationResult =>
  mutationOf('bulkUpdateUserCardLock', { input: { userId, cards, locked: isLocked } }, { bulkUpdateUserCardLock: { success: true } });

describe('starting', () => {
  it('says it is unavailable when no list was asked for yet, and when the page cannot run it', () => {
    const noList = rig();
    noList.view.start('price');
    expect(noList.states).toEqual([{ name: 'unavailable', loaded: 0, total: null }]);
    expect(noList.crawls).toHaveLength(0);
    const notReady = rig({ isReady: false });
    notReady.view.watch(listOperation(gridVariables()));
    notReady.view.start('price');
    expect(notReady.states).toEqual([{ name: 'unavailable', loaded: 0, total: null }]);
    expect(notReady.crawls).toHaveLength(0);
  });

  it('crawls the grid and never a picker the page asked for after it, since only the grid is served', () => {
    const picker = { userId: 'USER:1', modifier: { exclude: [1] }, rank: { include: [], exclude: ['F'] } };
    const withGrid = rig();
    withGrid.view.watch(listOperation(gridVariables(), 1));
    withGrid.view.watch(listOperation(picker, 2));
    withGrid.view.start('price');
    expect(withGrid.crawls).toHaveLength(1);
    expect(withGrid.crawls[0]?.operation.key).toBe(1);
    const onlyPicker = rig();
    onlyPicker.view.watch(listOperation(picker, 3));
    onlyPicker.view.start('price');
    expect(onlyPicker.crawls).toHaveLength(0);
    expect(onlyPicker.states).toEqual([{ name: 'unavailable', loaded: 0, total: null }]);
  });

  it('crawls the list the site asked for last and says it is loading, and how far it is', () => {
    const { view, states, crawls } = rig();
    view.watch(listOperation(gridVariables({ rank: { include: ['S'] } }), 1));
    view.watch(listOperation(gridVariables(), 2));
    view.start('price');
    expect(crawls).toHaveLength(1);
    expect(crawls[0]?.operation.key).toBe(2);
    expect(crawls[0]?.operation.context.suspense).toBe(true);
    expect(states).toEqual([{ name: 'loading', loaded: 0, total: null }]);
    crawls[0]?.take({ ...partOf(['a']), loaded: 40 });
    expect(states.at(-1)).toEqual({ name: 'loading', loaded: 40, total: 100 });
  });

  it('hands over every part as it comes: the slug of each card, whether it is a shard and whether it is locked', () => {
    const { view, crawls, rows } = rig();
    view.watch(listOperation(gridVariables()));
    view.start('site');
    crawls[0]?.take({ ...partOf([]), head: [rowOf('a', 0, true)], tail: [rowOf('z', 1)] });
    crawls[0]?.take(partOf(['b'], [], true));
    const plain = { rank: null, name: null, names: null, isShard: false, isLocked: false };
    expect(rows).toEqual([
      {
        viewId: 1,
        head: [{ ...plain, slug: 'a', cardId: 'id-a', isLocked: true }],
        tail: [{ ...plain, slug: 'z', cardId: 'id-z', isShard: true }],
        isWhole: false,
      },
      { viewId: 1, head: [{ ...plain, slug: 'b', cardId: 'id-b' }], tail: [], isWhole: true },
    ]);
  });

  it('reads the newest cards first whatever direction the site shows', () => {
    const { view, crawls } = rig();
    view.watch(listOperation(gridVariables({ orderDirection: 'ASC' })));
    view.start('price');
    expect((crawls[0]?.operation.variables as Variables).orderDirection).toBe('DESC');
  });

  it('gives a null for a card that has no slug', async () => {
    const harness = rig();
    harness.view.watch(listOperation(gridVariables()));
    harness.view.start('price');
    harness.crawls[0]?.finish({ ...listOf([]), head: [rowOf('a'), { node: { modifier: 0, card: { id: 'x' } } }] });
    await settle();
    expect(slugsIn(harness.rows[0])).toEqual(['a', null]);
  });

  it('says it is unavailable when the crawl cannot start, and failed when it fails', async () => {
    const cannot = rig();
    cannot.view.watch(listOperation(gridVariables()));
    cannot.view.start('price');
    cannot.crawls[0]?.finish(null);
    await settle();
    expect(cannot.states.at(-1)).toEqual({ name: 'unavailable', loaded: 0, total: null });
    const broken = rig();
    broken.view.watch(listOperation(gridVariables()));
    broken.view.start('price');
    broken.crawls[0]?.fail();
    await settle();
    expect(broken.states.at(-1)).toEqual({ name: 'failed', loaded: 0, total: null });
  });

  it('serves a collection without cards as an empty list, not as a failure', async () => {
    const { view, crawls, rows } = rig();
    view.watch(listOperation(gridVariables()));
    view.start('price');
    crawls[0]?.finish(listOf([]));
    await settle();
    expect(rows).toEqual([{ viewId: 1, head: [], tail: [], isWhole: true }]);
    view.receiveOrder({ viewId: 1, revision: 1, isContinued: false, descending: [], ascending: [] });
    expect(view.answer(listOperation(gridVariables()))?.userCards).toMatchObject({ edges: [], pageInfo: { hasNextPage: false, endCursor: null } });
  });

  it('hands over the names the site gives a card, in every language, next to its slug', async () => {
    const { view, crawls, rows } = rig();
    view.watch(listOperation(gridVariables()));
    view.start('site');
    const titled: Row = {
      node: { modifier: 0, card: { id: 'x', slug: 'x-x', titles: [{ lang: 'EN', content: 'Victor' }, { lang: 'RU', content: 'Виктор' }, null, {}] } },
    };
    crawls[0]?.finish({ ...listOf([]), head: [titled, rowOf('plain')] });
    await settle();
    expect(rows[0]?.head.map(({ name, names }) => [name, names])).toEqual([
      ['Виктор', 'Victor Виктор'],
      [null, null],
    ]);
  });

  it('forgets a crawl that was left for another one', async () => {
    const { view, crawls, rows, states } = rig();
    view.watch(listOperation(gridVariables()));
    view.start('price');
    view.watch(listOperation(gridVariables({ rank: { include: ['S'] } })));
    expect(crawls[0]?.signal.aborted).toBe(true);
    crawls[0]?.finish(listOf(['old']));
    await settle();
    expect(rows).toHaveLength(0);
    crawls[1]?.finish(listOf(['new']));
    await settle();
    expect(rows.map((sent) => [sent.viewId, slugsIn(sent)])).toEqual([[2, ['new']]]);
    expect(states.filter((state) => state.name === 'failed')).toHaveLength(0);
  });
});

describe('serving the list', () => {
  it('does not serve until the order has come: the grid keeps the list of the site', async () => {
    const { view } = await crawled();
    const asked = listOperation(gridVariables());
    expect(view.answer(asked)).toBeNull();
    expect(view.forwarded(asked)).toBe(asked);
  });

  it('serves from the moment the order has come: asks the grid again, which it then answers itself', async () => {
    const { view, redrives } = await served();
    expect(redrives).toHaveLength(1);
    expect(redrives[0]?.key).toBe(7);
    expect(slugsOf(view.answer(redrives[0]!))).toEqual(['c', 'a']);
    expect(slugsOf(view.answer(listOperation(gridVariables({ after: 'UgECAA_YJe18' }))))).toEqual(['c', 'a']);
  });

  it('keeps the direction the site asks for and the cursor of the version it serves', async () => {
    const { view } = await served();
    expect(slugsOf(view.answer(listOperation(gridVariables({ orderDirection: 'ASC', after: createPrivateCursor(1, 2) }))))).toEqual(['d', 'b', 'e', 'a']);
  });

  it('answers every row up to the end of the page asked for, with the type names the server used and a cursor for the next, as the cache would have merged them', async () => {
    const { view } = await served();
    const first = view.answer(listOperation(gridVariables()));
    expect(slugsOf(first)).toEqual(['c', 'a']);
    expect(first?.userCards.__typename).toBe('ConnectionOfCards');
    expect(first?.userCards.pageInfo).toEqual({ __typename: 'PageInfoOfCards', hasNextPage: true, endCursor: createPrivateCursor(1, 2) });
    const second = view.answer(listOperation(gridVariables({ after: createPrivateCursor(1, 2) })));
    expect(slugsOf(second)).toEqual(['c', 'a', 'e', 'b']);
    expect(second?.userCards.pageInfo).toMatchObject({ hasNextPage: true, endCursor: createPrivateCursor(1, 4) });
    const last = view.answer(listOperation(gridVariables({ after: createPrivateCursor(1, 4) })));
    expect(slugsOf(last)).toEqual(['c', 'a', 'e', 'b', 'd']);
    expect(last?.userCards.pageInfo).toMatchObject({ hasNextPage: false, endCursor: null });
  });

  it('answers the rows as they were crawled, the same objects, so nothing the card needs is lost', async () => {
    const { view, crawls } = await served();
    expect(crawls).toHaveLength(1);
    expect(view.answer(listOperation(gridVariables()))?.userCards.edges[0]).toEqual(rowOf('c'));
  });

  it('answers the other way round for the other direction of the site', async () => {
    const { view } = await served();
    expect(slugsOf(view.answer(listOperation(gridVariables({ orderDirection: 'ASC' }))))).toEqual(['d', 'b']);
  });

  it('starts over for a cursor of another version or of the server, instead of serving the middle of another list', async () => {
    const { view } = await served();
    for (const after of [createPrivateCursor(0, 2), createPrivateCursor(9, 2), 'UgECAA_YJe18', 'senkutools:price:broken']) {
      expect(slugsOf(view.answer(listOperation(gridVariables({ after }))))).toEqual(['c', 'a']);
    }
  });

  it('leaves alone the lists that are not the one it serves: another filter, another field, other names, another user', async () => {
    const { view } = await served();
    for (const variables of [
      gridVariables({ modifier: { include: [1] } }),
      gridVariables({ orderField: 'RANK' }),
      pickerOf(gridVariables()),
      gridVariables({ userId: 'USER:2' }),
      gridVariables({ animated: false }),
    ]) {
      const asked = listOperation(variables);
      expect(view.answer(asked)).toBeNull();
      expect(view.forwarded(asked)).toBe(asked);
    }
  });

  it('leaves a request without variables alone', async () => {
    const { view } = await served();
    const asked = listOperation({});
    expect(view.answer(asked)).toBeNull();
    expect(view.forwarded(asked)).toBe(asked);
  });

  it('turns a private cursor into the start of the real list when it is not serving that list, keeping the key', async () => {
    const { view } = await crawled();
    const sent = view.forwarded(listOperation(gridVariables({ after: createPrivateCursor(1, 4) })));
    expect(sent.variables).toEqual(gridVariables({ after: null }));
    expect(sent.key).toBe(7);
  });
});

describe('a list it does not serve', () => {
  it('gets no answer from it, so the site answers it, whatever was asked', async () => {
    const nothing = rig();
    expect(nothing.view.answer(listOperation(gridVariables()))).toBeNull();
    const crawling = await crawled();
    expect(crawling.view.answer(listOperation(gridVariables()))).toBeNull();
    const { view } = await served();
    for (const variables of [gridVariables({ orderField: 'RANK' }), gridVariables({ userId: 'USER:2' }), {}]) {
      expect(view.answer(listOperation(variables))).toBeNull();
    }
  });

  it('gets no answer after the view stopped', async () => {
    const { view } = await served();
    view.stop();
    expect(view.answer(listOperation(gridVariables()))).toBeNull();
  });
});

describe('the order', () => {
  it('is dropped when it is for another view, comes too early, names a row twice or a row the list does not have, or is not newer', async () => {
    const { view, rows, redrives } = await crawled();
    const viewId = rows[0]?.viewId ?? -1;
    const valid = { viewId, revision: 1, isContinued: false, descending: DESCENDING, ascending: ASCENDING };
    view.receiveOrder({ ...valid, viewId: viewId + 1 });
    view.receiveOrder({ ...valid, descending: [0, 0, 1, 2, 3] });
    view.receiveOrder({ ...valid, descending: [0, 1, 2, 3, -1] });
    view.receiveOrder({ ...valid, ascending: [0, 1, 2, 3, 7] });
    view.receiveOrder({ ...valid, revision: 0 });
    expect(redrives).toHaveLength(0);
    view.receiveOrder(valid);
    expect(redrives).toHaveLength(1);
    view.receiveOrder(valid);
    expect(redrives).toHaveLength(1);
  });

  it('may leave rows out, and then only the rows it names are served, in its order, with no page after the last of them', async () => {
    const { view, rows } = await crawled();
    view.receiveOrder({ viewId: rows[0]?.viewId ?? -1, revision: 1, isContinued: false, descending: [4, 2, 0], ascending: [0, 2, 4] });
    const first = view.answer(listOperation(gridVariables()));
    expect(slugsOf(first)).toEqual(['e', 'c']);
    expect(first?.userCards.pageInfo).toMatchObject({ hasNextPage: true, endCursor: createPrivateCursor(1, 2) });
    const last = view.answer(listOperation(gridVariables({ after: createPrivateCursor(1, 2) })));
    expect(slugsOf(last)).toEqual(['e', 'c', 'a']);
    expect(last?.userCards.pageInfo).toMatchObject({ hasNextPage: false, endCursor: null });
    expect(slugsOf(view.answer(listOperation(gridVariables({ orderDirection: 'ASC' }))))).toEqual(['a', 'c']);
  });

  it('may leave every row out, and then the list is served empty', async () => {
    const { view, rows, redrives } = await crawled();
    view.receiveOrder({ viewId: rows[0]?.viewId ?? -1, revision: 1, isContinued: false, descending: [], ascending: [] });
    expect(redrives).toHaveLength(1);
    const answer = view.answer(listOperation(gridVariables()));
    expect(answer?.userCards.edges).toEqual([]);
    expect(answer?.userCards.pageInfo).toMatchObject({ hasNextPage: false, endCursor: null });
  });

  it('is dropped before the first rows are there', () => {
    const { view, redrives } = rig();
    view.watch(listOperation(gridVariables()));
    view.start('price');
    view.receiveOrder({ viewId: 1, revision: 1, isContinued: false, descending: [], ascending: [] });
    expect(redrives).toHaveLength(0);
  });

  it('is replaced by a newer one for the same list under a new version, and the grid is asked again', async () => {
    const { view, redrives, rows } = await served();
    view.receiveOrder({ viewId: rows[0]?.viewId ?? -1, revision: 2, isContinued: false, descending: ASCENDING, ascending: DESCENDING });
    expect(redrives).toHaveLength(2);
    expect(slugsOf(view.answer(listOperation(gridVariables())))).toEqual(['d', 'b']);
    expect(slugsOf(view.answer(listOperation(gridVariables({ after: createPrivateCursor(1, 2) }))))).toEqual(['d', 'b']);
    expect(view.answer(listOperation(gridVariables()))?.userCards.pageInfo.endCursor).toBe(createPrivateCursor(2, 2));
  });

  it('is dropped when it comes for a view that was left for another', async () => {
    const { view, rows, redrives, crawls } = await crawled();
    view.watch(listOperation(gridVariables({ modifier: { include: [1] } })));
    crawls[1]?.finish(listOf(['x']));
    await settle();
    view.receiveOrder({ viewId: rows[0]?.viewId ?? -1, revision: 1, isContinued: false, descending: DESCENDING, ascending: ASCENDING });
    expect(redrives).toHaveLength(0);
  });
});

describe('stopping', () => {
  it('asks the grid again when it was serving, and the request then goes to the site from the first page of the real list', async () => {
    const { view, redrives } = await served();
    view.watch(listOperation(gridVariables({ after: createPrivateCursor(1, 2) }), 9));
    view.stop();
    expect(redrives).toHaveLength(2);
    expect(redrives[1]?.key).toBe(9);
    expect(view.forwarded(redrives[1]!).variables).toEqual(gridVariables({ after: null }));
  });

  it('asks for nothing when it was not serving, and stops the crawl', () => {
    const { view, redrives, crawls } = rig();
    view.watch(listOperation(gridVariables()));
    view.start('price');
    view.stop();
    expect(crawls[0]?.signal.aborted).toBe(true);
    expect(redrives).toHaveLength(0);
  });

  it('stops serving at once', async () => {
    const { view } = await served();
    view.stop();
    expect(view.answer(listOperation(gridVariables()))).toBeNull();
    expect(view.forwarded(listOperation(gridVariables({ after: createPrivateCursor(1, 2) }))).variables).toEqual(gridVariables({ after: null }));
  });

  it('serves a view that is started again under another version, so a cursor of the first one starts over', async () => {
    const { view, crawls, rows } = await served();
    view.stop();
    view.start('price');
    crawls[1]?.finish(listOf(SLUGS));
    await settle();
    view.receiveOrder({ viewId: rows.at(-1)?.viewId ?? -1, revision: 1, isContinued: false, descending: DESCENDING, ascending: ASCENDING });
    expect(slugsOf(view.answer(listOperation(gridVariables({ after: createPrivateCursor(1, 2) }))))).toEqual(['c', 'a']);
    expect(slugsOf(view.answer(listOperation(gridVariables({ after: createPrivateCursor(2, 2) }))))).toEqual(['c', 'a', 'e', 'b']);
  });

  it('can start again', async () => {
    const { view, crawls } = await served();
    view.stop();
    view.start('price');
    expect(crawls).toHaveLength(2);
  });
});

describe('the grid asking for another list', () => {
  it('starts over for it when the names and the user are the same and the filters are not', async () => {
    const { view, crawls, states } = await served();
    view.watch(listOperation(gridVariables({ modifier: { include: [1] } })));
    expect(crawls).toHaveLength(2);
    expect(crawls[0]?.signal.aborted).toBe(true);
    expect(states.at(-1)).toEqual({ name: 'loading', loaded: 0, total: null });
    expect(view.answer(listOperation(gridVariables({ modifier: { include: [1] } })))).toBeNull();
  });

  it('keeps following the same list when it asks again for a later page or the other direction', async () => {
    const { view, crawls } = await served();
    view.watch(listOperation(gridVariables({ after: createPrivateCursor(1, 2) }), 8));
    view.watch(listOperation(gridVariables({ orderDirection: 'ASC' }), 9));
    expect(crawls).toHaveLength(1);
  });

  it('is not moved by a picker, by the lists of other users, or by a request without variables', async () => {
    const { view, crawls } = await served();
    view.watch(listOperation(pickerOf(gridVariables())));
    view.watch(listOperation(gridVariables({ userId: 'USER:2' })));
    view.watch(listOperation({}));
    expect(crawls).toHaveLength(1);
  });

  it('does not start anything while it is off', () => {
    const { view, crawls } = rig();
    view.watch(listOperation(gridVariables()));
    view.watch(listOperation(gridVariables({ rank: { include: ['S'] } })));
    expect(crawls).toHaveLength(0);
  });

  it('does not start over while there is no view, after a crawl that failed', async () => {
    const { view, crawls } = rig();
    view.watch(listOperation(gridVariables()));
    view.start('price');
    crawls[0]?.fail();
    await settle();
    view.watch(listOperation(gridVariables({ rank: { include: ['S'] } })));
    expect(crawls).toHaveLength(1);
  });
});

describe('what the site does to the inventory meanwhile', () => {
  it('reads the list again after a forge it cannot place, keeps the rows it shows until the new ones have an order, and serves those under a new version', async () => {
    const { view, redrives, crawls, rows, states } = await served();
    view.handleMutation(forged());
    expect(redrives).toHaveLength(1);
    expect(crawls).toHaveLength(2);
    expect(states.at(-1)).toEqual({ name: 'loading', loaded: 0, total: null });
    expect(slugsOf(view.answer(listOperation(gridVariables())))).toEqual(['c', 'a']);
    crawls[1]?.finish(listOf(['n', 'm', 'k']));
    await settle();
    expect(slugsOf(view.answer(listOperation(gridVariables())))).toEqual(['c', 'a']);
    view.receiveOrder({ viewId: rows.at(-1)?.viewId ?? -1, revision: 1, isContinued: false, descending: [0, 1, 2], ascending: [2, 1, 0] });
    expect(redrives).toHaveLength(2);
    expect(slugsOf(view.answer(listOperation(gridVariables())))).toEqual(['n', 'm']);
    expect(view.answer(listOperation(gridVariables()))?.userCards.pageInfo.endCursor).toBe(createPrivateCursor(2, 2));
  });

  it('does the same after an accepted trade or offer, a restored forge, an opened pack and a claimed drop', async () => {
    for (const mutation of [
      accepted('acceptCardTrade'),
      accepted('acceptCardOffer'),
      mutationOf('restoreForge', {}, { restoreForge: { userId: 'USER:1' } }),
      mutationOf('openCardPack', {}, { openCardPack: { cards: [] } }),
      mutationOf('bulkChooseCardPackOpen', {}, { bulkChooseCardPackOpen: { cards: [] } }),
      mutationOf('claimCardDrop', {}, { claimCardDrop: { card: {} } }),
    ]) {
      const { view, crawls } = await served();
      view.handleMutation(mutation);
      expect(crawls).toHaveLength(2);
    }
  });

  it('places the cards of a forge itself, reads nothing again, and hands the new rows over without a loading flash', async () => {
    const { view, crawls, rows, states, redrives } = await served();
    const statesBefore = states.length;
    view.handleMutation(
      mutationOf(
        'forgeCards',
        { input: {} },
        {
          forgeCards: {
            userId: 'USER:1',
            removeUserCards: [{ cardId: 'id-a', modifier: 0 }],
            updateUserCards: [{ cardId: 'id-b', modifier: 0, quantity: 2 }],
            addUserCards: [{ modifier: 0, quantity: 1, locked: false, card: { id: 'id-n', slug: 'n', rank: 'A', animated: false, explicit: false } }],
          },
        }
      )
    );
    expect(crawls).toHaveLength(1);
    expect(states).toHaveLength(statesBefore);
    expect(rows).toHaveLength(2);
    expect(slugsIn(rows[1])).toEqual(['n', 'b', 'c', 'd', 'e']);
    expect(slugsOf(view.answer(listOperation(gridVariables())))).toEqual(['c', 'a']);
    view.receiveOrder({ viewId: rows[1]!.viewId, revision: 1, isContinued: false, descending: [0, 1, 2, 3, 4], ascending: [4, 3, 2, 1, 0] });
    expect(slugsOf(view.answer(listOperation(gridVariables())))).toEqual(['n', 'b']);
    expect(redrives).toHaveLength(2);
  });

  it('hands the rows over again when a forge only changes quantities, and ignores a forge of another user', async () => {
    const { view, crawls, rows, redrives } = await served();
    view.handleMutation(mutationOf('forgeCards', { input: {} }, { forgeCards: { userId: 'USER:2', removeUserCards: [{ cardId: 'id-a', modifier: 0 }] } }));
    expect(crawls).toHaveLength(1);
    expect(redrives).toHaveLength(1);

    view.handleMutation(
      mutationOf('forgeCards', { input: {} }, { forgeCards: { userId: 'USER:1', updateUserCards: [{ cardId: 'id-c', modifier: 0, quantity: 5 }] } })
    );
    expect(crawls).toHaveLength(1);
    expect(slugsIn(rows[1])).toEqual(SLUGS);
    view.receiveOrder({ viewId: rows[1]?.viewId ?? -1, revision: 1, isContinued: false, descending: DESCENDING, ascending: ASCENDING });
    expect(redrives).toHaveLength(2);
    expect(view.answer(listOperation(gridVariables()))?.userCards.edges[0]?.node.quantity).toBe(5);
  });

  it('re-crawls when a forge cannot be placed in site sort order or has an unjudgeable color filter', async () => {
    const withColor = await served(gridVariables({ color: { include: ['RED'] } }));
    withColor.view.handleMutation(
      mutationOf(
        'forgeCards',
        { input: {} },
        {
          forgeCards: {
            userId: 'USER:1',
            addUserCards: [{ modifier: 0, card: { id: 'id-z', slug: 'z', rank: 'B', animated: false, explicit: false } }],
          },
        }
      )
    );
    expect(withColor.crawls).toHaveLength(2);

    const rankSiteSort = rig();
    rankSiteSort.view.watch(listOperation(gridVariables({ orderField: 'RANK' })));
    rankSiteSort.view.start('site');
    rankSiteSort.crawls[0]?.finish(listOf(SLUGS));
    await settle();
    rankSiteSort.view.receiveOrder({
      viewId: rankSiteSort.rows[0]!.viewId,
      revision: 1,
      isContinued: false,
      descending: [0, 1, 2, 3, 4],
      ascending: [0, 1, 2, 3, 4],
    });
    rankSiteSort.view.handleMutation(
      mutationOf(
        'forgeCards',
        { input: {} },
        {
          forgeCards: {
            userId: 'USER:1',
            addUserCards: [{ modifier: 0, card: { id: 'id-z', slug: 'z', rank: 'B', animated: false, explicit: false } }],
          },
        }
      )
    );
    expect(rankSiteSort.crawls).toHaveLength(2);
  });

  it('does nothing when the action failed, was refused, or is not about the inventory', async () => {
    const { view, crawls, redrives } = await served();
    view.handleMutation(mutationOf('forgeCards', {}, null, new Error('x')));
    view.handleMutation(mutationOf('forgeCards', {}, { forgeCards: null }));
    view.handleMutation(accepted('acceptCardTrade', false));
    view.handleMutation(accepted('declineCardTrade'));
    view.handleMutation(mutationOf('forgeCards', {}, null));
    expect(crawls).toHaveLength(1);
    expect(redrives).toHaveLength(1);
  });

  it('does nothing when it is off', async () => {
    const { view, crawls } = await served();
    view.stop();
    view.handleMutation(forged());
    expect(crawls).toHaveLength(1);
  });

  it('writes a lock into the rows it serves, and only for that card and modifier of that user', async () => {
    const harness = await served();
    const { view } = harness;
    change(
      harness,
      locked([
        { cardId: 'id-c', modifier: 0 },
        { cardId: 'id-b', modifier: 1 },
      ])
    );
    change(harness, locked([{ cardId: 'id-a', modifier: 0 }], true, 'USER:2'));
    expect(lockedOf(view.answer(listOperation(gridVariables({ after: createPrivateCursor(1, 2) }))))).toEqual([true, false, false, false]);
    change(harness, locked([{ cardId: 'id-c', modifier: 0 }], false));
    expect(lockedOf(view.answer(listOperation(gridVariables())))[0]).toBe(false);
  });

  it('keeps the list for a lock and asks the grid again once, so its answer shows the lock', async () => {
    const harness = await served();
    const { view, crawls, redrives } = harness;
    change(
      harness,
      locked([
        { cardId: 'id-c', modifier: 0 },
        { cardId: 'id-a', modifier: 0 },
      ])
    );
    expect(crawls).toHaveLength(1);
    expect(redrives).toHaveLength(2);
    expect(redrives[1]?.key).toBe(7);
    expect(lockedOf(view.answer(redrives[1]!))).toEqual([true, true]);
  });

  it('answers a locked row as a new object, so a card that compares its row by reference draws the lock', async () => {
    const harness = await served();
    const { view } = harness;
    const before = view.answer(listOperation(gridVariables()))?.userCards.edges ?? [];
    change(harness, locked([{ cardId: 'id-c', modifier: 0 }]));
    const after = view.answer(listOperation(gridVariables()))?.userCards.edges ?? [];
    expect(after[0]).not.toBe(before[0]);
    expect(after[0]?.node).not.toBe(before[0]?.node);
    expect(after[1]).toBe(before[1]);
    expect(before[0]?.node.locked).toBe(false);
  });

  it('does not ask the grid again for a lock of a card it does not hold, of another user, or while it is not serving', async () => {
    const harness = await served();
    const { redrives } = harness;
    change(harness, locked([{ cardId: 'id-z', modifier: 0 }]));
    change(harness, locked([{ cardId: 'id-c', modifier: 0 }], true, 'USER:2'));
    expect(redrives).toHaveLength(1);
    const crawling = await crawled();
    crawling.view.handleMutation(locked([{ cardId: 'id-c', modifier: 0 }]));
    expect(crawling.redrives).toHaveLength(0);
  });

  it('crawls again for a lock that came while the list was still being crawled, because the crawl may have read the old state', () => {
    const { view, crawls } = rig();
    view.watch(listOperation(gridVariables()));
    view.start('price');
    view.handleMutation(locked([{ cardId: 'id-c', modifier: 0 }]));
    expect(crawls).toHaveLength(2);
    expect(crawls[0]?.signal.aborted).toBe(true);
  });

  it('ignores a lock that is not whole', async () => {
    const { view, redrives } = await served();
    const success = { bulkUpdateUserCardLock: { success: true } };
    view.handleMutation(mutationOf('bulkUpdateUserCardLock', { input: { userId: 'USER:1', cards: 'x', locked: true } }, success));
    view.handleMutation(mutationOf('bulkUpdateUserCardLock', { input: { userId: 'USER:1', cards: [{ cardId: 'id-c', modifier: 0 }] } }, success));
    view.handleMutation(mutationOf('bulkUpdateUserCardLock', {}, success));
    view.handleMutation(
      mutationOf(
        'bulkUpdateUserCardLock',
        { input: { userId: 'USER:1', cards: [{ cardId: 'id-c', modifier: 0 }], locked: true } },
        { bulkUpdateUserCardLock: { success: false } }
      )
    );
    expect(lockedOf(view.answer(listOperation(gridVariables())))).toEqual([false, false]);
    expect(redrives).toHaveLength(1);
  });
});

const siteGridVariables = (extra: Variables = {}): Variables => ({
  after: null,
  userId: 'USER:1',
  orderDirection: 'DESC',
  orderField: 'CREATED_AT',
  rank: { include: [] },
  color: { include: [] },
  modifier: { include: [0] },
  animated: null,
  explicit: null,
  ...extra,
});

const windowVariables = (extra: Variables = {}): Variables => ({
  userId: 'USER:1',
  orderField: 'CREATED_AT',
  orderDirection: 'DESC',
  after: null,
  rank: { include: [], exclude: [] },
  color: { include: [] },
  modifier: { exclude: [] },
  animated: null,
  explicit: null,
  ...extra,
});

const deckVariables = (extra: Variables = {}): Variables => ({
  userId: 'USER:1',
  orderField: 'CREATED_AT',
  orderDirection: 'DESC',
  after: null,
  rank: { include: [] },
  color: { include: [] },
  modifier: { exclude: [1] },
  animated: null,
  explicit: null,
  ...extra,
});

const servedIn = async (scope: ListScope, variables: Variables) => {
  const harness = rig({ scope });
  harness.view.watch(listOperation(variables));
  harness.view.start('price');
  harness.crawls[0]?.finish(listOf(SLUGS));
  await settle();
  harness.view.receiveOrder({ viewId: harness.rows[0]?.viewId ?? -1, revision: 1, isContinued: false, descending: DESCENDING, ascending: ASCENDING });
  return harness;
};

describe('the lists of the site as they are asked since the 29.10 build, the same names in every place', () => {
  it('keeps the grid on its list when a window of the same user asks for its picker with the same names', async () => {
    const { view, crawls } = await servedIn('grid', siteGridVariables());
    view.watch(listOperation(windowVariables(), 3));
    view.watch(listOperation(deckVariables(), 4));
    expect(crawls).toHaveLength(1);
    expect(view.answer(listOperation(windowVariables()))).toBeNull();
  });
});

describe('a view of the pickers', () => {
  it('crawls the picker the site asked for last and never the grid', () => {
    const { view, crawls } = rig({ scope: 'picker' });
    view.watch(listOperation(windowVariables(), 1));
    view.watch(listOperation(siteGridVariables(), 2));
    view.start('price');
    expect(crawls).toHaveLength(1);
    expect(crawls[0]?.operation.key).toBe(1);
    const gridOnly = rig({ scope: 'picker' });
    gridOnly.view.watch(listOperation(siteGridVariables()));
    gridOnly.view.start('price');
    expect(gridOnly.crawls).toHaveLength(0);
    expect(gridOnly.states).toEqual([{ name: 'unavailable', loaded: 0, total: null }]);
  });

  it('serves its window the sorted list and leaves the grid to the grid', async () => {
    const { view, redrives } = await servedIn('picker', windowVariables());
    expect(slugsOf(view.answer(redrives[0]!))).toEqual(['c', 'a']);
    expect(slugsOf(view.answer(listOperation(windowVariables())))).toEqual(['c', 'a']);
    const grid = listOperation(siteGridVariables({ after: createPrivateCursor(1, 2) }));
    expect(view.answer(grid)).toBeNull();
    expect(view.forwarded(grid)).toBe(grid);
  });

  it('follows its window to the list of another user, as the two steps of a trade window list the partner and then the own cards', async () => {
    const { view, crawls } = await servedIn('picker', windowVariables({ userId: 'USER:2' }));
    view.watch(listOperation(windowVariables({ userId: 'USER:1' })));
    expect(crawls).toHaveLength(2);
    expect((crawls[1]?.operation.variables as Variables).userId).toBe('USER:1');
  });

  it('is not moved by a picker of another kind, told apart by the fields of its filters: a window over the deck builder', async () => {
    const { view, crawls } = await servedIn('picker', deckVariables());
    view.watch(listOperation(windowVariables()));
    view.watch(listOperation(windowVariables({ userId: 'USER:2' })));
    expect(crawls).toHaveLength(1);
  });
});

describe('restarting', () => {
  it('reads the list it serves again, keeps the rows it has meanwhile, and serves the new ones under a new version', async () => {
    const { view, redrives, crawls, rows } = await servedIn('picker', windowVariables());
    view.restart();
    expect(crawls).toHaveLength(2);
    expect(redrives).toHaveLength(1);
    expect(slugsOf(view.answer(listOperation(windowVariables())))).toEqual(['c', 'a']);
    crawls[1]?.finish(listOf(['n', 'm', 'k']));
    await settle();
    view.receiveOrder({ viewId: rows.at(-1)?.viewId ?? -1, revision: 1, isContinued: false, descending: [0, 1, 2], ascending: [2, 1, 0] });
    expect(redrives).toHaveLength(2);
    expect(slugsOf(view.answer(listOperation(windowVariables())))).toEqual(['n', 'm']);
    expect(view.answer(listOperation(windowVariables()))?.userCards.pageInfo.endCursor).toBe(createPrivateCursor(2, 2));
  });

  it('does nothing while it is off', () => {
    const { view, crawls, redrives } = rig({ scope: 'picker' });
    view.watch(listOperation(windowVariables()));
    view.restart();
    expect(crawls).toHaveLength(0);
    expect(redrives).toHaveLength(0);
  });
});

describe('a list that is still being read', () => {
  const reading = () => {
    const harness = rig();
    harness.view.watch(listOperation(gridVariables()));
    harness.view.start('site');
    harness.crawls[0]?.take(partOf(['a', 'b', 'c'], ['z', 'y']));
    return harness;
  };

  it('is served as soon as its first rows have an order, the rows from the far end counted from the end', () => {
    const { view, redrives } = reading();
    view.receiveOrder({ viewId: 1, revision: 1, isContinued: false, descending: [1, -2, -1], ascending: [-1, -2, 1] });
    expect(redrives).toHaveLength(1);
    const first = view.answer(listOperation(gridVariables()));
    expect(slugsOf(first)).toEqual(['b', 'y']);
    expect(first?.userCards.__typename).toBe('ConnectionOfCards');
    expect(slugsOf(view.answer(listOperation(gridVariables({ orderDirection: 'ASC' }))))).toEqual(['z', 'y']);
  });

  it('keeps the numbers of the rows while more of them arrive', () => {
    const { view, crawls } = reading();
    crawls[0]?.take(partOf(['d'], ['x'], true));
    view.receiveOrder({ viewId: 1, revision: 1, isContinued: false, descending: [3, -3], ascending: [-3, 3] });
    expect(slugsOf(view.answer(listOperation(gridVariables())))).toEqual(['d', 'x']);
    expect(slugsOf(view.answer(listOperation(gridVariables({ orderDirection: 'ASC' }))))).toEqual(['x', 'd']);
  });

  it('stays as long as the site has paged it when the same question gets more rows, and starts over for another question', () => {
    const { view, crawls } = reading();
    view.receiveOrder({ viewId: 1, revision: 1, isContinued: false, descending: [0, 1, 2], ascending: [2, 1, 0] });
    const next = listOperation(gridVariables({ after: view.answer(listOperation(gridVariables()))?.userCards.pageInfo.endCursor }));
    expect(slugsOf(view.answer(next))).toEqual(['a', 'b', 'c']);
    crawls[0]?.take(partOf(['d', 'e'], [], true));
    view.receiveOrder({ viewId: 1, revision: 2, isContinued: true, descending: [0, 1, 2, 3, 4], ascending: [4, 3, 2, 1, 0] });
    expect(slugsOf(view.answer(next))).toEqual(['a', 'b', 'c', 'd']);
    view.receiveOrder({ viewId: 1, revision: 3, isContinued: false, descending: [0, 1, 2, 3], ascending: [3, 2, 1, 0] });
    expect(slugsOf(view.answer(next))).toEqual(['a', 'b']);
  });

  it('waits for the whole list when it is read again, so a long list does not shrink to its first rows', async () => {
    const { view, crawls, redrives } = await served();
    view.restart();
    crawls[1]?.take(partOf(['n']));
    view.receiveOrder({ viewId: 2, revision: 1, isContinued: true, descending: [0], ascending: [0] });
    expect(redrives).toHaveLength(1);
    expect(slugsOf(view.answer(listOperation(gridVariables())))).toEqual(['c', 'a']);
    crawls[1]?.take(partOf(['m'], [], true));
    view.receiveOrder({ viewId: 2, revision: 2, isContinued: true, descending: [0, 1], ascending: [1, 0] });
    expect(slugsOf(view.answer(listOperation(gridVariables())))).toEqual(['n', 'm']);
  });

  it('drops an order for a row that has not come yet, from either end', () => {
    const { view, redrives } = reading();
    view.receiveOrder({ viewId: 1, revision: 1, isContinued: false, descending: [3], ascending: [0] });
    view.receiveOrder({ viewId: 1, revision: 1, isContinued: false, descending: [0], ascending: [-3] });
    expect(redrives).toHaveLength(0);
  });

  it('gives the grid its own list back when the reading fails after some rows were shown', async () => {
    const { view, crawls, states, redrives } = reading();
    view.receiveOrder({ viewId: 1, revision: 1, isContinued: false, descending: [0], ascending: [0] });
    crawls[0]?.fail();
    await settle();
    expect(states.at(-1)?.name).toBe('failed');
    view.stop();
    expect(redrives).toHaveLength(2);
    expect(view.answer(redrives[1]!)).toBeNull();
  });

  it('keeps the rows from both ends in the order of the site when a lock comes after the last of them', () => {
    const harness = reading();
    harness.crawls[0]?.take(partOf(['d'], ['x'], true));
    harness.view.handleMutation(locked([{ cardId: 'id-y', modifier: 0 }]));
    expect(harness.crawls).toHaveLength(1);
    expect(slugsIn(harness.rows.at(-1))).toEqual(['a', 'b', 'c', 'd', 'x', 'y', 'z']);
    expect(harness.rows.at(-1)?.head.map(({ isLocked }) => isLocked)).toEqual([false, false, false, false, false, true, false]);
  });
});

describe('the direction of the site', () => {
  it('is followed without reading anything again', async () => {
    const { view, crawls } = await served();
    const flipped = listOperation(gridVariables({ orderDirection: 'ASC' }), 9);
    view.watch(flipped);
    expect(crawls).toHaveLength(1);
    expect(slugsOf(view.answer(flipped))).toEqual(['d', 'b']);
  });
});

describe('the order asked for', () => {
  it('changes without reading anything again', async () => {
    const { view, crawls, redrives } = await served();
    view.start('site');
    view.start('site');
    expect(crawls).toHaveLength(1);
    expect(redrives).toHaveLength(1);
  });

  it('decides whether a forged card has to have a known place: any place will do among prices', async () => {
    const addition = { modifier: 0, card: { id: 'id-z', slug: 'z', rank: 'B', animated: false, explicit: false } };
    const forge = mutationOf('forgeCards', { input: {} }, { forgeCards: { userId: 'USER:1', addUserCards: [addition] } });
    const { view, crawls } = await served(gridVariables({ orderField: 'RANK' }));
    view.handleMutation(forge);
    expect(crawls).toHaveLength(1);
    view.start('site');
    view.handleMutation(forge);
    expect(crawls).toHaveLength(2);
  });
});
