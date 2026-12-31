import { isListScope, type ListScope } from './list-scope';
import { defineSignal } from './signal';

export const LIST_VIEW_ATTRIBUTE = 'data-senkutools-price-view';
export const LIST_VIEW_PROTOCOL = 3;

export const canLeaveRowsOut = (pageDocument: Document): boolean =>
  Number(pageDocument.documentElement.getAttribute(LIST_VIEW_ATTRIBUTE)) >= LIST_VIEW_PROTOCOL;

export type ListStateName = 'loading' | 'unavailable' | 'failed';

const STATE_NAMES: readonly unknown[] = ['loading', 'unavailable', 'failed'];

export type ViewSort = 'price' | 'site';

const VIEW_SORTS: readonly unknown[] = ['price', 'site'];

export interface ListState {
  name: ListStateName;
  loaded: number;
  total: number | null;
}

export interface RowFacts {
  slug: string | null;
  cardId: string | null;
  rank: string | null;
  name: string | null;
  names: string | null;
  isShard: boolean;
  isLocked: boolean;
}

export interface ListRows {
  viewId: number;
  head: RowFacts[];
  tail: RowFacts[];
  isWhole: boolean;
}

export interface ListOrder {
  viewId: number;
  revision: number;
  isContinued: boolean;
  descending: number[];
  ascending: number[];
}

export interface ListSwitch {
  scope: ListScope;
  isOn: boolean;
  sort: ViewSort;
}

export interface ScopedState extends ListState {
  scope: ListScope;
}

export interface ScopedRows extends ListRows {
  scope: ListScope;
}

export interface ScopedOrder extends ListOrder {
  scope: ListScope;
}

const isCount = (candidate: unknown): candidate is number => typeof candidate === 'number' && Number.isSafeInteger(candidate) && candidate >= 0;

const isIndexList = (candidate: unknown): candidate is number[] => Array.isArray(candidate) && candidate.every(Number.isSafeInteger);

const isTextOrNull = (candidate: unknown): boolean => candidate === null || typeof candidate === 'string';

const isRowFacts = (candidate: unknown): boolean => {
  const { slug, cardId, rank, name, names, isShard, isLocked } = (candidate ?? {}) as Partial<RowFacts>;
  return [slug, cardId, rank, name, names].every(isTextOrNull) && typeof isShard === 'boolean' && typeof isLocked === 'boolean';
};

const isRowFactsList = (candidate: unknown): candidate is RowFacts[] => Array.isArray(candidate) && candidate.every(isRowFacts);

export const listViewSignal = defineSignal<ListSwitch>('senkutools:price-view', ({ scope, isOn, sort }) =>
  isListScope(scope) && typeof isOn === 'boolean' && VIEW_SORTS.includes(sort) ? { scope, isOn, sort: sort as ViewSort } : null
);

export const listStateSignal = defineSignal<ScopedState>('senkutools:price-state', ({ scope, name, loaded, total }) =>
  isListScope(scope) && STATE_NAMES.includes(name) && isCount(loaded)
    ? { scope, name: name as ListStateName, loaded, total: isCount(total) ? total : null }
    : null
);

export const listRowsSignal = defineSignal<ScopedRows>('senkutools:price-rows', ({ scope, viewId, head, tail, isWhole }) =>
  isListScope(scope) && isCount(viewId) && isRowFactsList(head) && isRowFactsList(tail) && typeof isWhole === 'boolean'
    ? { scope, viewId, head, tail, isWhole }
    : null
);

export const listOrderSignal = defineSignal<ScopedOrder>('senkutools:price-order', ({ scope, viewId, revision, isContinued, descending, ascending }) =>
  isListScope(scope) && isCount(viewId) && isCount(revision) && typeof isContinued === 'boolean' && isIndexList(descending) && isIndexList(ascending)
    ? { scope, viewId, revision, isContinued, descending, ascending }
    : null
);
