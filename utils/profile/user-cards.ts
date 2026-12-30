import { ApiError, execute, type Transport } from '../shared/graphql';
import { createListWalk, type ListWalk, type WalkCursors, type WalkPage } from '../shared/list-walk';
import { USER_CARDS_PAGE_SIZE, WALK_MAX_ROUNDS } from '../shared/paging';

export interface UserCard {
  slug: string;
  quantity: number;
  shard: boolean;
}

export interface FetchOptions {
  onProgress?: (loaded: number) => void;
  signal?: AbortSignal;
}

const OPERATION = 'UserCards';
const PART_FILTERS = ['modifier: {include: [0]}, rank: {include: [F]}', 'modifier: {include: [0]}, rank: {exclude: [F]}', 'modifier: {exclude: [0]}'] as const;
const DIRECTION_BY_END = { head: 'DESC', tail: 'ASC' } as const;
const ROWS = '{ totalCount pageInfo { hasNextPage endCursor } edges { node { quantity modifier shard card { slug } } } }';

interface UserCardNode {
  quantity?: unknown;
  modifier?: unknown;
  shard?: unknown;
  card?: { slug?: unknown } | null;
}

interface Connection {
  totalCount?: unknown;
  pageInfo?: { hasNextPage?: boolean; endCursor?: string | null } | null;
  edges?: ({ node: UserCardNode | null } | null)[] | null;
}

type CollectionAnswer = Partial<Record<string, Connection | null>>;

interface CollectionPart {
  index: number;
  filters: string;
  walk: ListWalk<UserCardNode>;
}

const keyOf = ({ card, modifier }: UserCardNode): string | null =>
  typeof card?.slug === 'string' && card.slug !== '' ? `${card.slug}:${String(modifier)}` : null;

const listNameOf = (end: keyof WalkCursors, { index }: CollectionPart): string => `${end}${index}`;

const listOf = (part: CollectionPart, end: keyof WalkCursors): string => {
  const name = listNameOf(end, part);
  const order = `orderBy: {field: CREATED_AT, direction: ${DIRECTION_BY_END[end]}}`;
  return `${name}: userCards(userId: $userId, first: ${USER_CARDS_PAGE_SIZE}, after: $${name}, ${order}, ${part.filters}) ${ROWS}`;
};

function documentOf(parts: readonly CollectionPart[]): string {
  const cursors = parts.map((part) => `$${listNameOf('head', part)}: String, $${listNameOf('tail', part)}: String`);
  const lists = parts.map((part) => `${listOf(part, 'head')} ${listOf(part, 'tail')}`);
  return `query ${OPERATION}($userId: ID!, ${cursors.join(', ')}) { ${lists.join(' ')} }`;
}

const cursorsOf = (parts: readonly CollectionPart[]): Record<string, string | null> =>
  Object.fromEntries(
    parts.flatMap((part) => {
      const { head, tail } = part.walk.cursors();
      return [
        [listNameOf('head', part), head],
        [listNameOf('tail', part), tail],
      ];
    })
  );

function readPage(connection: Connection | null | undefined): WalkPage<UserCardNode> {
  const { edges, pageInfo, totalCount } = connection ?? {};
  return {
    rows: (edges ?? []).flatMap((edge) => edge?.node ?? []),
    endCursor: pageInfo?.endCursor ?? null,
    hasNextPage: pageInfo?.hasNextPage === true,
    totalCount: typeof totalCount === 'number' ? totalCount : null,
  };
}

function toCard({ card, quantity, shard }: UserCardNode): UserCard | null {
  if (typeof card?.slug !== 'string' || typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0) return null;
  return { slug: card.slug, quantity, shard: shard === true };
}

const loadedCountOf = (parts: readonly CollectionPart[]): number => parts.reduce((total, { walk }) => total + walk.loadedCount(), 0);

export async function fetchUserCards(userId: string, { onProgress, signal }: FetchOptions = {}, transport?: Transport): Promise<UserCard[]> {
  const parts = PART_FILTERS.map((filters, index): CollectionPart => ({ index, filters, walk: createListWalk(keyOf) }));
  let unread = parts;
  for (let round = 0; round < WALK_MAX_ROUNDS && unread.length > 0; round++) {
    const answer = await execute<CollectionAnswer>(null, documentOf(unread), OPERATION, { userId, ...cursorsOf(unread) }, transport, signal);
    for (const part of unread) part.walk.take(readPage(answer[listNameOf('head', part)]), readPage(answer[listNameOf('tail', part)]));
    onProgress?.(loadedCountOf(parts));
    unread = unread.filter(({ walk }) => !walk.isDone());
  }
  if (unread.length > 0) throw new ApiError('limit');
  return parts.flatMap(({ walk }) => walk.rows().flatMap((node) => toCard(node) ?? []));
}

type StoredCard = [string, number, 0 | 1];

const isStoredCard = (value: unknown): value is StoredCard =>
  Array.isArray(value) && value.length === 3 && typeof value[0] === 'string' && typeof value[1] === 'number' && (value[2] === 0 || value[2] === 1);

export const packCards = (cards: UserCard[]): StoredCard[] => cards.map(({ slug, quantity, shard }): StoredCard => [slug, quantity, shard ? 1 : 0]);

export const unpackCards = (list: unknown): UserCard[] =>
  Array.isArray(list) ? list.filter(isStoredCard).map(([slug, quantity, shard]) => ({ slug, quantity, shard: shard === 1 })) : [];
