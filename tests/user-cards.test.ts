import { describe, expect, it } from 'vitest';

import { fetchUserCards, packCards, unpackCards } from '../utils/profile/user-cards';
import type { Transport } from '../utils/shared/graphql';
import { WALK_MAX_ROUNDS } from '../utils/shared/paging';
import { answerCollection, type CollectionRequest, type ServedCard } from './helpers/collection-server';

const PAGE_SIZE = 2;

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const serve = (answer: (sent: CollectionRequest, index: number) => Response) => {
  const sent: CollectionRequest[] = [];
  const transport: Transport = {
    fetch: (_url: RequestInfo | URL, init?: RequestInit) => {
      sent.push(JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as CollectionRequest);
      return Promise.resolve(answer(sent.at(-1) as CollectionRequest, sent.length - 1));
    },
    sleep: () => Promise.resolve(),
    random: () => 0,
  };
  return { sent, transport };
};

const serveCards = (cards: ServedCard[], pageSize = PAGE_SIZE) => serve((request) => json(answerCollection(request, cards, pageSize)));

const many = (count: number, prefix: string, over: Partial<ServedCard>): ServedCard[] =>
  Array.from({ length: count }, (_, index) => ({ slug: `${prefix}-${index}`, ...over }));

const listsIn = (request: CollectionRequest | undefined): string[] =>
  [...(request?.query ?? '').matchAll(/(\w+): userCards\(/g)].map((match) => match[1] ?? '');

const bySlug = (left: { slug: string }, right: { slug: string }): number => left.slug.localeCompare(right.slug);

describe('fetchUserCards', () => {
  it('reads the F cards, the other cards and the shards together, each from both ends', async () => {
    const cards = [...many(7, 'f', { rank: 'F' }), ...many(3, 'd', { rank: 'D' }), ...many(5, 'piece', { rank: 'D', modifier: 1, shard: true })];
    const { sent, transport } = serveCards(cards);
    const read = await fetchUserCards('user-1', undefined, transport);
    expect([...read].sort(bySlug)).toEqual(cards.map(({ slug, shard = false }) => ({ slug, quantity: 1, shard })).sort(bySlug));
    expect(sent).toHaveLength(2);
    expect(listsIn(sent[0])).toEqual(['head0', 'tail0', 'head1', 'tail1', 'head2', 'tail2']);
  });

  it('stops asking for a part it has read to the end', async () => {
    const { sent, transport } = serveCards([...many(9, 'f', { rank: 'F' }), ...many(2, 'x', { rank: 'X' })]);
    expect(await fetchUserCards('user-1', undefined, transport)).toHaveLength(11);
    expect(sent.map(listsIn).map((lists) => lists.length)).toEqual([6, 2, 2]);
    expect(sent[1]?.variables).toEqual({ userId: 'user-1', head0: 'f-1:0', tail0: 'f-7:0' });
  });

  it('reads a rank it has never heard of', async () => {
    const { transport } = serveCards([{ slug: 'brand-new', rank: 'Z' }]);
    expect(await fetchUserCards('user-1', undefined, transport)).toEqual([{ slug: 'brand-new', quantity: 1, shard: false }]);
  });

  it('keeps a card and its shard apart', async () => {
    const { transport } = serveCards([
      { slug: 'same', rank: 'D', quantity: 2 },
      { slug: 'same', rank: 'D', modifier: 1, shard: true, quantity: 3 },
    ]);
    expect(await fetchUserCards('user-1', undefined, transport)).toEqual([
      { slug: 'same', quantity: 2, shard: false },
      { slug: 'same', quantity: 3, shard: true },
    ]);
  });

  it('tells how many cards it has read after every answer', async () => {
    const progress: number[] = [];
    const { transport } = serveCards(many(9, 'f', { rank: 'F' }));
    await fetchUserCards('user-1', { onProgress: (loaded) => progress.push(loaded) }, transport);
    expect(progress).toEqual([4, 8, 9]);
  });

  it('asks only for the fields it uses, a hundred rows a list', async () => {
    const { sent, transport } = serveCards([]);
    await fetchUserCards('user-1', undefined, transport);
    expect(sent[0]?.query).toContain('edges { node { quantity modifier shard card { slug } } }');
    expect(sent[0]?.query).toContain('first: 100');
    expect(sent[0]?.query).not.toMatch(/image|titles|locked/);
    expect(sent[0]?.operationName).toBe('UserCards');
  });

  it('skips a card without a usable quantity', async () => {
    const { transport } = serveCards([
      { slug: 'zero', quantity: 0 },
      { slug: 'negative', quantity: -3 },
      { slug: 'text', quantity: '4' },
      { slug: 'kept', quantity: 3 },
    ]);
    expect(await fetchUserCards('user-1', undefined, transport)).toEqual([{ slug: 'kept', quantity: 3, shard: false }]);
  });

  it('answers an empty list for an empty or missing inventory', async () => {
    expect(await fetchUserCards('user-1', undefined, serveCards([]).transport)).toEqual([]);
    const missing = serve(() => json({ data: { head0: null } }));
    expect(await fetchUserCards('user-1', undefined, missing.transport)).toEqual([]);
    expect(missing.sent).toHaveLength(1);
  });

  it('gives up instead of walking for ever', async () => {
    const endless = (index: number) => ({
      totalCount: 1_000_000,
      pageInfo: { hasNextPage: true, endCursor: `c${index}` },
      edges: [{ node: { quantity: 1, modifier: 0, shard: false, card: { slug: `s-${index}` } } }],
    });
    const { sent, transport } = serve((_request, index) => json({ data: { head0: endless(2 * index), tail0: endless(2 * index + 1) } }));
    expect(await fetchUserCards('user-1', undefined, transport).catch((thrown: unknown) => thrown)).toMatchObject({ failure: 'limit' });
    expect(sent).toHaveLength(WALK_MAX_ROUNDS);
  });

  it('passes an api failure on', async () => {
    const { transport } = serve(() => json({}, 503));
    expect(await fetchUserCards('user-1', undefined, transport).catch((thrown: unknown) => thrown)).toMatchObject({ failure: 'http', status: 503 });
  });

  it('sends nothing once it is told to stop', async () => {
    const controller = new AbortController();
    controller.abort();
    const { sent, transport } = serveCards([]);
    const asked = fetchUserCards('user-1', { signal: controller.signal }, transport);
    expect(await asked.catch((thrown: unknown) => thrown)).toMatchObject({ failure: 'network' });
    expect(sent).toHaveLength(0);
  });
});

describe('packed cards', () => {
  const cards = [
    { slug: 'a-a', quantity: 2, shard: false },
    { slug: 'b-b', quantity: 1, shard: true },
  ];

  it('stores every card as a short row', () => {
    expect(packCards(cards)).toEqual([
      ['a-a', 2, 0],
      ['b-b', 1, 1],
    ]);
  });

  it('reads back what it stored', () => {
    expect(unpackCards(JSON.parse(JSON.stringify(packCards(cards))))).toEqual(cards);
  });

  it('survives damaged data by dropping what it cannot read', () => {
    expect(unpackCards([['ok', 3, 0], 'junk', ['bad', '1', 0], ['flag', 1, 5], null, ['piece', 2, 1]])).toEqual([
      { slug: 'ok', quantity: 3, shard: false },
      { slug: 'piece', quantity: 2, shard: true },
    ]);
    expect(unpackCards('garbage')).toEqual([]);
  });
});
