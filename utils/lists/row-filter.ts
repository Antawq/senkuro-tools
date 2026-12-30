import { normalizeText, searchWordsOf } from '../shared/card-search';
import { effectivePrice, PRICE_DECIMALS } from '../shared/cards';
import type { Database } from '../shared/database';
import type { ListFilters } from '../shared/list-filters';
import type { RowFacts } from '../shared/list-signal';
import { isInRange } from './price-range';

const WORD_SEPARATOR = ' ';
const NAME_SEPARATOR = ',';

export interface PriceSource {
  database: Database;
  commission: boolean;
}

type RowTest = (row: RowFacts) => boolean;

export const searchKeyOf = (query: string): string | null =>
  query
    .split(NAME_SEPARATOR)
    .map((name) => searchWordsOf(name).join(WORD_SEPARATOR))
    .filter(Boolean)
    .join(NAME_SEPARATOR) || null;

export function priceOf({ slug }: Pick<RowFacts, 'slug'>, { database, commission }: PriceSource): number | null {
  const entry = slug === null ? undefined : database[slug];
  return entry && Number.isFinite(entry.price) ? Number(effectivePrice(entry.price, commission).toFixed(PRICE_DECIMALS)) : null;
}

const searchTexts = new WeakMap<RowFacts, string>();

function searchTextOf(row: RowFacts, database: Database): string {
  let text = searchTexts.get(row);
  if (text === undefined) {
    const entry = row.slug === null ? undefined : database[row.slug];
    const sources = [entry?.name, entry?.manga, row.names, row.slug?.replaceAll('-', WORD_SEPARATOR)];
    text = normalizeText(sources.filter(Boolean).join(WORD_SEPARATOR));
    searchTexts.set(row, text);
  }
  return text;
}

function nameTestOf(searchKey: string, database: Database): RowTest {
  const names = searchKey.split(NAME_SEPARATOR).map((name) => name.split(WORD_SEPARATOR));
  return (row) => {
    const text = searchTextOf(row, database);
    return names.some((words) => words.every((word) => text.includes(word)));
  };
}

export function createRowFilter({ range, search, lock, shards }: ListFilters, source: PriceSource): RowTest {
  const tests: RowTest[] = [];
  if (shards !== 'all') tests.push(({ isShard }) => isShard === (shards === 'shards'));
  if (lock !== 'all') tests.push(({ isLocked }) => isLocked === (lock === 'locked'));
  if (range !== null) tests.push((row) => isInRange(priceOf(row, source), range));
  if (search !== null) tests.push(nameTestOf(search, source.database));
  return (row) => tests.every((test) => test(row));
}
