import { pageFrom } from './two-ended-list';

export interface ServedCard {
  slug: string;
  quantity?: unknown;
  modifier?: number;
  shard?: boolean;
  rank?: string;
}

export interface CollectionRequest {
  query: string;
  operationName: string;
  variables: Record<string, unknown>;
}

const LIST = /(head|tail)(\d+): userCards\(([^)]*)\)/g;

const isAskedBy = (filters: string, { modifier = 0, rank = 'F' }: ServedCard): boolean => {
  if (filters.includes('modifier: {include: [0]}') && modifier !== 0) return false;
  if (filters.includes('modifier: {exclude: [0]}') && modifier === 0) return false;
  if (filters.includes('rank: {include: [F]}') && rank !== 'F') return false;
  return !(filters.includes('rank: {exclude: [F]}') && rank === 'F');
};

const keyOf = ({ slug, modifier = 0 }: ServedCard): string => `${slug}:${modifier}`;

const edgeOf = ({ slug, quantity = 1, modifier = 0, shard = false }: ServedCard) => ({ node: { quantity, modifier, shard, card: { slug } } });

export function answerCollection({ query, variables }: CollectionRequest, cards: readonly ServedCard[], pageSize = 100): { data: Record<string, unknown> } {
  const lists = [...query.matchAll(LIST)].map(([, end = '', index = '', filters = '']) => {
    const asked = cards.filter((card) => isAskedBy(filters, card));
    const page = pageFrom(asked.map(keyOf), (variables[`${end}${index}`] as string | null | undefined) ?? null, end as 'head' | 'tail', pageSize);
    const edges = page.rows.flatMap((key) => asked.filter((card) => keyOf(card) === key).map(edgeOf));
    return [`${end}${index}`, { totalCount: page.totalCount, pageInfo: { hasNextPage: page.hasNextPage, endCursor: page.endCursor }, edges }];
  });
  return { data: Object.fromEntries(lists) as Record<string, unknown> };
}
