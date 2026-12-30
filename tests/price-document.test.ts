import { describe, expect, it } from 'vitest';

import { Kind, parse, print } from '@0no-co/graphql.web';

import { CRAWL_OPERATION, crawlDocumentOf } from '../utils/inventory/price-document';
import { USER_CARDS_PAGE_SIZE } from '../utils/shared/paging';

const LIST = `
  query fetchUserCards($after: String, $userId: ID!, $orderField: UserCardOrderField = CREATED_AT, $orderDirection: OrderDirection = DESC, $rank: UserCardRankFilter) {
    userCards(first: 20, after: $after, userId: $userId, orderBy: { field: $orderField, direction: $orderDirection }, rank: $rank) {
      edges { node { ...Row } }
      pageInfo { hasNextPage endCursor }
    }
  }
  fragment Row on UserCard { quantity modifier card { id slug } }
`;

const text = (source: string): string => crawlDocumentOf(parse(source))?.text ?? '';

describe('crawlDocumentOf', () => {
  it('asks for the biggest page, the total and a name of its own, and reports the page size the site uses', () => {
    const crawl = crawlDocumentOf(parse(LIST));
    expect(crawl?.pageSize).toBe(20);
    expect(crawl?.text).toContain(`first: ${USER_CARDS_PAGE_SIZE}`);
    expect(crawl?.text).toContain(`query ${CRAWL_OPERATION}(`);
    expect(crawl?.text).toContain('totalCount');
  });

  it('asks for the same list twice, the second time from the far end with a cursor of its own', () => {
    const lists = parse(text(LIST)).definitions.flatMap((definition) =>
      definition.kind === Kind.OPERATION_DEFINITION ? definition.selectionSet.selections.map((selection) => print(selection).replace(/\s+/g, ' ')) : []
    );
    expect(lists).toHaveLength(2);
    expect(lists[0]).toMatch(
      /^head: userCards\( ?first: 100,? after: \$after,? userId: \$userId,? orderBy: \{field: \$orderField, direction: \$orderDirection\},? rank: \$rank ?\)/
    );
    expect(lists[1]).toMatch(
      /^tail: userCards\( ?first: 100,? after: \$tailAfter,? userId: \$userId,? orderBy: \{field: \$orderField, direction: \$tailDirection\},? rank: \$rank ?\)/
    );
    expect(text(LIST)).toContain('$tailAfter: String');
    expect(text(LIST)).toContain('$tailDirection: OrderDirection!');
  });

  it('keeps the variables, the ordering and the fragments of the site document', () => {
    const crawl = text(LIST);
    expect(crawl).toContain('$after: String');
    expect(crawl).toContain('$orderField: UserCardOrderField = CREATED_AT');
    expect(crawl).toContain('$rank: UserCardRankFilter');
    expect(crawl).toContain('fragment Row on UserCard');
  });

  it('asks for the type name in every selection below the root, because the cache needs it to store the rows', () => {
    const crawl = parse(text(LIST));
    const names: string[] = [];
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node || typeof node !== 'object') return;
      const selections = (node as { selections?: { name?: { value: string } }[] }).selections;
      if (selections) names.push(selections.map((selection) => selection.name?.value ?? '...').join());
      Object.values(node).forEach(walk);
    };
    walk(crawl);
    const below = names.slice(1);
    expect(names[0]).not.toContain('__typename');
    expect(below.length).toBeGreaterThan(3);
    expect(below.every((fields) => fields.split(',').includes('__typename') || fields === '...')).toBe(true);
  });

  it('does not add the type name twice when the site document already has it', () => {
    const crawl = text(
      `query fetchUserCards($after: String, $orderDirection: OrderDirection) { userCards(first: 5, after: $after, orderBy: { direction: $orderDirection }) { __typename edges { __typename node { id } } } }`
    );
    expect(crawl.match(/__typename/g)).toHaveLength(6);
  });

  it('prints something the server can read back', () => {
    const crawl = crawlDocumentOf(parse(LIST));
    expect(() => parse(crawl?.text ?? '')).not.toThrow();
  });

  it('says nothing when the document is not the list document it knows', () => {
    expect(crawlDocumentOf(null)).toBeNull();
    expect(crawlDocumentOf({ kind: 'Document' })).toBeNull();
    expect(crawlDocumentOf(parse('query other { viewer { id } }'))).toBeNull();
    expect(crawlDocumentOf(parse('query fetchUserCards($first: Int) { userCards(first: $first) { edges { node { id } } } }'))).toBeNull();
    expect(crawlDocumentOf(parse('query fetchUserCards { userCards { edges { node { id } } } }'))).toBeNull();
    expect(crawlDocumentOf(parse('query fetchUserCards($after: String) { userCards(first: 5, after: $after) { edges { node { id } } } }'))).toBeNull();
    expect(crawlDocumentOf(parse('query fetchUserCards($by: Order) { userCards(first: 5, orderBy: $by) { edges { node { id } } } }'))).toBeNull();
  });
});
