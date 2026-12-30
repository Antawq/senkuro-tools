import { describe, expect, it } from 'vitest';

import type { Transport } from '../utils/shared/graphql';
import { CRAWL_OPERATION } from '../utils/inventory/crawl-document';
import { crawlList, slugOf, type ListPart } from '../utils/inventory/list-crawl';
import { WALK_MAX_ROUNDS } from '../utils/shared/paging';
import { cardIds, pageFrom } from './helpers/two-ended-list';

interface Sent {
  query: string;
  operationName: string;
  variables: Record<string, unknown>;
}

const PAGE_SIZE = 3;

const row = (slug: string, modifier = 0) => ({
  __typename: 'UserCardEdge',
  node: { __typename: 'UserCard', quantity: 1, modifier, locked: false, card: { __typename: 'Card', id: `id-${slug}`, slug } },
});

const connection = (edges: unknown[], next: string | null, total: number | null = null) => ({
  __typename: 'UserCardConnection',
  totalCount: total,
  edges,
  pageInfo: { __typename: 'PageInfo', hasNextPage: next !== null, endCursor: next },
});

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const urlOf = (input: RequestInfo | URL): string => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

const serve = (answer: (sent: Sent, index: number) => unknown) => {
  const sent: Sent[] = [];
  const urls: string[] = [];
  const sleeps: number[] = [];
  const transport: Transport = {
    endpoint: 'https://api.senkuro.me/graphql',
    fetch: (url: RequestInfo | URL, init?: RequestInit) => {
      urls.push(urlOf(url));
      sent.push(JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Sent);
      return Promise.resolve(json(answer(sent.at(-1) as Sent, sent.length - 1)));
    },
    sleep: (delayMs: number) => {
      sleeps.push(delayMs);
      return Promise.resolve();
    },
    random: () => 0,
  };
  return { sent, urls, sleeps, transport };
};

const serveList = (slugs: string[]) => {
  const endOf = (after: unknown, end: 'head' | 'tail') => {
    const page = pageFrom(slugs, (after as string | null) ?? null, end, PAGE_SIZE);
    return connection(
      page.rows.map((slug) => row(slug)),
      page.hasNextPage ? page.endCursor : null,
      page.totalCount
    );
  };
  return serve(({ variables }) => ({ data: { head: endOf(variables.after, 'head'), tail: endOf(variables.tailAfter, 'tail') } }));
};

const bothEnds = (list: unknown) => ({ data: { head: list, tail: list } });

const VARIABLES = { userId: 'USER:1', modifier: { include: [0] }, orderField: 'CREATED_AT', orderDirection: 'DESC' };

describe('crawlList', () => {
  it('reads the list from both ends at once and gives it back in the order of the site', async () => {
    const slugs = cardIds(11);
    const { sent, urls, sleeps, transport } = serveList(slugs);
    const parts: ListPart[] = [];
    const crawled = await crawlList({ text: 'query X { x }', variables: VARIABLES, transport, onPart: (part) => parts.push(part) });
    expect(crawled.rows.map(slugOf)).toEqual(slugs);
    expect(sent.map((request) => request.variables)).toEqual([
      { ...VARIABLES, after: null, tailAfter: null, tailDirection: 'ASC' },
      { ...VARIABLES, after: 'card-3', tailAfter: 'card-9', tailDirection: 'ASC' },
    ]);
    expect(sent.every((request) => request.query === 'query X { x }' && request.operationName === CRAWL_OPERATION)).toBe(true);
    expect(new Set(urls)).toEqual(new Set(['https://api.senkuro.me/graphql']));
    expect(sleeps).toEqual([]);
    expect(parts.map(({ head, tail, loaded, total, isWhole }) => [head.map(slugOf), tail.map(slugOf), loaded, total, isWhole])).toEqual([
      [slugs.slice(0, 3), slugs.slice(8).reverse(), 6, 11, false],
      [slugs.slice(3, 6), slugs.slice(6, 8).reverse(), 11, 11, true],
    ]);
  });

  it('turns the far end around when the site lists the oldest cards first', async () => {
    const { sent, transport } = serveList(cardIds(2));
    await crawlList({ text: 'q', variables: { ...VARIABLES, orderDirection: 'ASC' }, transport });
    expect(sent[0]?.variables.tailDirection).toBe('DESC');
  });

  it('keeps the type names the server uses, so the rows can be handed back as the server sent them', async () => {
    const { transport } = serve(() => bothEnds(connection([row('a-a')], null)));
    const crawled = await crawlList({ text: 'q', variables: VARIABLES, transport });
    expect(crawled).toMatchObject({ connectionType: 'UserCardConnection', pageInfoType: 'PageInfo' });
    expect(crawled.rows).toEqual([row('a-a')]);
  });

  it('drops a row it has seen and a row it cannot place, and keeps the same card in another modifier', async () => {
    const { transport } = serve(() => bothEnds(connection([row('a-a'), row('a-a'), { node: null }, null, { node: { modifier: 0 } }, row('a-a', 1)], null)));
    const crawled = await crawlList({ text: 'q', variables: VARIABLES, transport });
    expect(crawled.rows.map((entry) => `${slugOf(entry)}:${String(entry.node.modifier)}`)).toEqual(['a-a:0', 'a-a:1']);
  });

  it('stops with an error at the round limit instead of walking on', async () => {
    const { sent, transport } = serve((_request, index) => ({
      data: { head: connection([row(`h-${index}`)], `h${index}`, 1_000_000), tail: connection([row(`t-${index}`)], `t${index}`, 1_000_000) },
    }));
    await expect(crawlList({ text: 'q', variables: VARIABLES, transport })).rejects.toMatchObject({ failure: 'limit' });
    expect(sent).toHaveLength(WALK_MAX_ROUNDS);
  });

  it('fails when the server answers something that is not a list, and when a request fails', async () => {
    const empty = serve(() => bothEnds(null));
    await expect(crawlList({ text: 'q', variables: VARIABLES, transport: empty.transport })).rejects.toMatchObject({ failure: 'decode' });
    const half = serve(() => ({ data: { head: connection([row('a-a')], null), tail: null } }));
    await expect(crawlList({ text: 'q', variables: VARIABLES, transport: half.transport })).rejects.toMatchObject({ failure: 'decode' });
    const refused = serve(() => ({ errors: [{ message: 'no' }] }));
    await expect(crawlList({ text: 'q', variables: VARIABLES, transport: refused.transport })).rejects.toMatchObject({ failure: 'graphql' });
  });

  it('stops asking when it is told to stop', async () => {
    const controller = new AbortController();
    const { sent, transport } = serve((_request, index) => {
      if (index === 1) controller.abort();
      return { data: { head: connection([row(`h-${index}`)], `h${index}`, 100), tail: connection([row(`t-${index}`)], `t${index}`, 100) } };
    });
    await expect(crawlList({ text: 'q', variables: VARIABLES, transport, signal: controller.signal })).rejects.toMatchObject({ failure: 'network' });
    expect(sent).toHaveLength(2);
  });
});
