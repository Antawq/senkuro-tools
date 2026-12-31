import { writeAttribute } from '../shared/dom';
import type { ListChange, ListFilters, LockView, ShardView } from '../shared/list-filters';
import { rangeKeyOf, readRangeKey } from './price-range';
import { searchKeyOf } from '../shared/search-terms';

const RANGE_ATTRIBUTE = 'data-senkutools-price-range';
const SEARCH_ATTRIBUTE = 'data-senkutools-search';
const LOCK_ATTRIBUTE = 'data-senkutools-lock';
const SHARDS_ATTRIBUTE = 'data-senkutools-shards';
const ENTERED_ATTRIBUTE = 'data-senkutools-search-entered';

const LOCK_VIEWS: readonly LockView[] = ['unlocked', 'locked'];
const SHARD_VIEWS: readonly ShardView[] = ['cards', 'shards'];

export const NO_FILTERS: ListFilters = { range: null, search: null, lock: 'all', shards: 'all' };

export const readFilters = (toolbar: Element): ListFilters => ({
  range: readRangeKey(toolbar.getAttribute(RANGE_ATTRIBUTE)),
  search: toolbar.getAttribute(SEARCH_ATTRIBUTE),
  lock: LOCK_VIEWS.find((view) => view === toolbar.getAttribute(LOCK_ATTRIBUTE)) ?? 'all',
  shards: SHARD_VIEWS.find((view) => view === toolbar.getAttribute(SHARDS_ATTRIBUTE)) ?? 'all',
});

const attributesOf = ({ range, search, lock, shards }: ListFilters): [string, string | null][] => [
  [RANGE_ATTRIBUTE, rangeKeyOf(range)],
  [SEARCH_ATTRIBUTE, search === null ? null : searchKeyOf(search)],
  [LOCK_ATTRIBUTE, lock === 'all' ? null : lock],
  [SHARDS_ATTRIBUTE, shards === 'all' ? null : shards],
];

export const isSearchEntered = (toolbar: Element): boolean => toolbar.hasAttribute(ENTERED_ATTRIBUTE);

export function changeFilters(toolbar: Element, { isSearchEntered: isEntered = isSearchEntered(toolbar), ...change }: ListChange): boolean {
  const wanted: [string, string | null][] = [...attributesOf({ ...readFilters(toolbar), ...change }), [ENTERED_ATTRIBUTE, isEntered ? '' : null]];
  const changed = wanted.filter(([name, text]) => toolbar.getAttribute(name) !== text);
  for (const [name, text] of changed) writeAttribute(toolbar, name, text);
  return changed.length > 0;
}

export const clearFilters = (toolbar: Element): void => void changeFilters(toolbar, { ...NO_FILTERS, isSearchEntered: false });

export const filtersKeyOf = (filters: ListFilters): string | null => {
  const texts = attributesOf(filters).map(([, text]) => text);
  return texts.some((text) => text !== null) ? JSON.stringify(texts) : null;
};

export const isFiltered = (toolbar: Element): boolean => filtersKeyOf(readFilters(toolbar)) !== null;
