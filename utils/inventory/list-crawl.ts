import { ApiError, execute, type Transport } from '../shared/graphql';
import { createListWalk, type WalkPage, type WalkStep } from '../shared/list-walk';
import { WALK_MAX_ROUNDS } from '../shared/paging';
import type { Variables } from './list-families';
import { CRAWL_OPERATION } from './crawl-document';
import { TAIL_CURSOR_VARIABLE, TAIL_DIRECTION_VARIABLE } from './tail-list';

export const DEFAULT_CONNECTION_TYPE = 'UserCardConnection';
export const DEFAULT_PAGE_INFO_TYPE = 'PageInfo';

export interface RowCard {
  id?: unknown;
  slug?: unknown;
  rank?: unknown;
  animated?: unknown;
  explicit?: unknown;
  titles?: unknown;
  [key: string]: unknown;
}

export interface RowNode {
  userId?: unknown;
  cardId?: unknown;
  quantity?: unknown;
  modifier?: unknown;
  shard?: unknown;
  locked?: unknown;
  card?: RowCard | null;
  [key: string]: unknown;
}

export interface Row {
  __typename?: unknown;
  node: RowNode;
}

export interface CrawledList {
  rows: Row[];
  connectionType: string;
  pageInfoType: string;
}

export interface ListPart extends WalkStep<Row> {
  loaded: number;
  total: number | null;
  isWhole: boolean;
  connectionType: string;
  pageInfoType: string;
}

export interface CrawlRequest {
  text: string;
  variables: Variables;
  transport: Transport;
  signal?: AbortSignal;
  onPart?: (part: ListPart) => void;
}

interface Connection {
  __typename?: unknown;
  totalCount?: unknown;
  edges?: ({ node?: RowNode | null } | null)[] | null;
  pageInfo?: { __typename?: unknown; hasNextPage?: unknown; endCursor?: unknown } | null;
}

interface CrawlAnswer {
  head?: Connection | null;
  tail?: Connection | null;
}

export const slugOf = (row: Row): string | null => (typeof row.node.card?.slug === 'string' ? row.node.card.slug : null);

const SITE_LANGUAGE = 'RU';

interface CardTitle {
  lang?: unknown;
  content: string;
}

const titlesOf = ({ node: { card } }: Row): CardTitle[] =>
  Array.isArray(card?.titles) ? (card.titles as (Partial<CardTitle> | null)[]).filter((title): title is CardTitle => typeof title?.content === 'string') : [];

export const cardIdOf = (row: Row): string | null => (typeof row.node.card?.id === 'string' ? row.node.card.id : null);

export const rankOf = (row: Row): string | null => (typeof row.node.card?.rank === 'string' ? row.node.card.rank : null);

export function shownNameOf(row: Row): string | null {
  const titles = titlesOf(row);
  return (titles.find(({ lang }) => lang === SITE_LANGUAGE) ?? titles[0])?.content ?? null;
}

export const namesOf = (row: Row): string | null =>
  titlesOf(row)
    .map(({ content }) => content)
    .join(' ') || null;

export const modifierOf = (modifier: unknown): number => (typeof modifier === 'number' ? modifier : 0);

const keyOf = (row: Row): string | null => (typeof row.node.card?.id === 'string' ? `${row.node.card.id}:${modifierOf(row.node.modifier)}` : null);

const typeNameOf = (candidate: unknown, fallback: string): string => (typeof candidate === 'string' && candidate !== '' ? candidate : fallback);

const oppositeOf = (direction: unknown): 'ASC' | 'DESC' => (direction === 'ASC' ? 'DESC' : 'ASC');

function readPage(connection: Connection | null | undefined): WalkPage<Row> {
  if (!connection || !Array.isArray(connection.edges)) throw new ApiError('decode');
  const { endCursor, hasNextPage } = connection.pageInfo ?? {};
  return {
    rows: connection.edges.filter((edge): edge is Row => Boolean(edge?.node)),
    endCursor: typeof endCursor === 'string' ? endCursor : null,
    hasNextPage: hasNextPage === true,
    totalCount: typeof connection.totalCount === 'number' ? connection.totalCount : null,
  };
}

export async function crawlList({ text, variables, transport, signal, onPart }: CrawlRequest): Promise<CrawledList> {
  const walk = createListWalk(keyOf);
  const tailDirection = oppositeOf(variables.orderDirection);
  for (let round = 0; round < WALK_MAX_ROUNDS; round++) {
    const cursors = walk.cursors();
    const ends = { after: cursors.head, [TAIL_CURSOR_VARIABLE]: cursors.tail, [TAIL_DIRECTION_VARIABLE]: tailDirection };
    const { head, tail } = await execute<CrawlAnswer>(null, text, CRAWL_OPERATION, { ...variables, ...ends }, transport, signal);
    const step = walk.take(readPage(head), readPage(tail));
    const typeNames = {
      connectionType: typeNameOf(head?.__typename, DEFAULT_CONNECTION_TYPE),
      pageInfoType: typeNameOf(head?.pageInfo?.__typename, DEFAULT_PAGE_INFO_TYPE),
    };
    onPart?.({ ...step, loaded: walk.loadedCount(), total: walk.totalCount(), isWhole: walk.isDone(), ...typeNames });
    if (walk.isDone()) return { rows: walk.rows(), ...typeNames };
  }
  throw new ApiError('limit');
}
