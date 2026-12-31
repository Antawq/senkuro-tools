import { describe, expect, it } from 'vitest';

import { Client, gql, makeOperation, type OperationResult } from '@urql/core';

import { createKeptRows } from '../utils/inventory/kept-rows';
import type { Row } from '../utils/inventory/list-crawl';
import type { Variables } from '../utils/inventory/list-families';
import { delegateExchange } from '../utils/shared/delegate-exchange';
import { createSiteClient, SITE_URL, tick } from './helpers/site-client';

const LIST = gql`
  query fetchUserCards($userId: ID!, $rank: [String!], $modifier: [Int!]) {
    userCards(userId: $userId, rank: $rank, modifier: $modifier) {
      edges {
        node {
          modifier
        }
      }
    }
  }
`;

const rowOf = (slug: string, modifier = 0): Row => ({ node: { modifier, locked: false, card: { id: `id-${slug}`, slug } } });

const grid = (extra: Variables = {}): Variables => ({ userId: 'USER:1', modifier: { include: [0] }, rank: { include: [] }, ...extra });
const narrow = grid({ rank: { include: ['S'] } });

const CARDS = ['a', 'b', 'c'].map((slug) => rowOf(slug));
const SHARDS = ['a', 'x'].map((slug) => rowOf(slug, 1));

const listOf = (variables: Variables): Row[] => {
  const { include: ranks = [] } = variables.rank as { include?: string[] };
  if (ranks.length > 0) return CARDS.slice(2);
  return (variables.modifier as { include: number[] }).include.includes(1) ? SHARDS : CARDS;
};

const keysOf = (result: OperationResult | undefined): string[] =>
  (result?.data as { userCards: { edges: Row[] } }).userCards.edges.map(({ node }) => `${String(node.card?.slug)}:${String(node.modifier)}`);

const setup = () => {
  const selected = new Set<string>();
  const served: Row[] = [];
  const counts: number[] = [];
  const holder: { client: Client | null } = { client: null };
  const site = createSiteClient((operation) => ({
    data: { userCards: { edges: listOf(operation.variables as Variables), pageInfo: { hasNextPage: true, endCursor: 'next' } } },
  }));
  const kept = createKeptRows({
    readSelected: () => [...selected],
    readServed: () => served,
    publishCount: (count) => void counts.push(count),
    redrive: (operation) =>
      holder.client?.reexecuteOperation(makeOperation(operation.kind, operation, { ...operation.context, requestPolicy: 'network-only' })),
  });
  const client = new Client({ url: SITE_URL, exchanges: [kept.exchange, delegateExchange(site.client)] });
  holder.client = client;
  const ask = (variables: Variables): OperationResult[] => {
    const results: OperationResult[] = [];
    client.query(LIST, variables).subscribe((result) => results.push(result));
    return results;
  };
  return { selected, served, counts, kept, ask };
};

describe('the selected rows of the card grid', () => {
  it('leave a list alone while nothing is selected', () => {
    const { ask, counts } = setup();
    expect(keysOf(ask(grid()).at(-1))).toEqual(['a:0', 'b:0', 'c:0']);
    expect(counts).toEqual([0]);
  });

  it('are added at the end of the next list that lacks them, and counted', () => {
    const { ask, selected, counts } = setup();
    ask(grid());
    selected.add('a:0').add('c:0');
    const results = ask(narrow);
    expect(keysOf(results.at(-1))).toEqual(['c:0', 'a:0']);
    expect((results.at(-1)?.data as { userCards: { pageInfo: unknown } }).userCards.pageInfo).toEqual({ hasNextPage: true, endCursor: 'next' });
    expect(counts.at(-1)).toBe(1);
  });

  it('go on from list to list, a card apart from its shard', () => {
    const { ask, selected } = setup();
    ask(grid());
    selected.add('a:0');
    expect(keysOf(ask(grid({ modifier: { include: [1] } })).at(-1))).toEqual(['a:1', 'x:1', 'a:0']);
    selected.add('x:1');
    expect(keysOf(ask(narrow).at(-1))).toEqual(['c:0', 'a:0', 'x:1']);
  });

  it('bring the asked rows of the served list along once, so that they can be selected', async () => {
    const { ask, served, kept, counts } = setup();
    const results = ask(narrow);
    served.push(...CARDS);
    kept.bring(['b:0', 'c:0', 'stranger:0']);
    await tick();
    expect(keysOf(results.at(-1))).toEqual(['c:0', 'b:0']);
    expect(counts.at(-1)).toBe(1);
    kept.refresh();
    await tick();
    expect(keysOf(results.at(-1))).toEqual(['c:0']);
  });

  it('are dropped once they are no longer selected and the list is looked at again', async () => {
    const { ask, selected, kept, counts } = setup();
    ask(grid());
    selected.add('a:0').add('b:0');
    const results = ask(narrow);
    expect(keysOf(results.at(-1))).toEqual(['c:0', 'a:0', 'b:0']);
    selected.clear();
    kept.refresh();
    await tick();
    expect(keysOf(results.at(-1))).toEqual(['c:0']);
    expect(counts.at(-1)).toBe(0);
  });

  it('never go into the list of another person', () => {
    const { ask, selected } = setup();
    ask(grid());
    selected.add('a:0');
    expect(keysOf(ask({ ...narrow, userId: 'USER:2' }).at(-1))).toEqual(['c:0']);
  });

  it('never go into the lists of the windows', () => {
    const { ask, selected, counts } = setup();
    ask(grid());
    selected.add('a:0');
    expect(keysOf(ask({ ...narrow, modifier: { exclude: [1] } }).at(-1))).toEqual(['c:0']);
    expect(counts).toEqual([0]);
  });
});
