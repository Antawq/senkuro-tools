import { normalizeText, searchWordsOf } from '../shared/card-search';
import { effectivePrice, PRICE_DECIMALS } from '../shared/cards';
import type { Database, NameBook } from '../shared/card-tables';
import type { ListFilters } from '../shared/list-filters';
import type { RowFacts } from '../shared/list-signal';
import { isInRange } from './price-range';

const WORD_SEPARATOR = ' ';
const NAME_SEPARATOR = ',';

export interface ListSource {
  database: Database;
  names: NameBook | null;
  commission: boolean;
}

type RowTest = (row: RowFacts) => boolean;

export const searchKeyOf = (query: string): string | null =>
  query
    .split(NAME_SEPARATOR)
    .map((name) => searchWordsOf(name).join(WORD_SEPARATOR))
    .filter(Boolean)
    .join(NAME_SEPARATOR) || null;

export function priceOf({ slug }: Pick<RowFacts, 'slug'>, { database, commission }: Pick<ListSource, 'database' | 'commission'>): number | null {
  const entry = slug === null ? undefined : database.find(slug);
  return entry && Number.isFinite(entry.price) ? Number(effectivePrice(entry.price, commission).toFixed(PRICE_DECIMALS)) : null;
}

interface SearchText {
  names: NameBook | null;
  text: string;
}

const searchTexts = new WeakMap<RowFacts, SearchText>();

function searchTextOf(row: RowFacts, names: NameBook | null): string {
  const known = searchTexts.get(row);
  if (known?.names === names) return known.text;
  const { name, manga } = names?.get(row.slug ?? '') ?? {};
  const sources = [name, manga, row.names, row.slug?.replaceAll('-', WORD_SEPARATOR)];
  const text = normalizeText(sources.filter(Boolean).join(WORD_SEPARATOR));
  searchTexts.set(row, { names, text });
  return text;
}

function nameTestOf(searchKey: string, book: NameBook | null): RowTest {
  const names = searchKey.split(NAME_SEPARATOR).map((name) => name.split(WORD_SEPARATOR));
  return (row) => {
    const text = searchTextOf(row, book);
    return names.some((words) => words.every((word) => text.includes(word)));
  };
}

export function createRowFilter({ range, search, lock, shards }: ListFilters, source: ListSource): RowTest {
  const tests: RowTest[] = [];
  if (shards !== 'all') tests.push(({ isShard }) => isShard === (shards === 'shards'));
  if (lock !== 'all') tests.push(({ isLocked }) => isLocked === (lock === 'locked'));
  if (range !== null) tests.push((row) => isInRange(priceOf(row, source), range));
  if (search !== null) tests.push(nameTestOf(search, source.names));
  return (row) => tests.every((test) => test(row));
}
