import { effectivePrice, PRICE_DECIMALS } from '../shared/cards';
import type { Database, NameBook } from '../shared/card-tables';
import type { ListFilters } from '../shared/list-filters';
import type { RowFacts } from '../shared/list-signal';
import { hasWords, termsOf, type SearchTerm } from '../shared/search-terms';
import { findPacks, type PackBook } from '../shared/card-packs';
import { isInRange } from './price-range';
import { rowTextsOf } from './row-texts';

export interface SearchSource {
  names: NameBook | null;
  packs: PackBook | null;
}

export interface ListSource extends SearchSource {
  database: Database;
  commission: boolean;
}

type RowTest = (row: RowFacts) => boolean;

export function priceOf({ slug }: Pick<RowFacts, 'slug'>, { database, commission }: Pick<ListSource, 'database' | 'commission'>): number | null {
  const entry = slug === null ? undefined : database.find(slug);
  return entry && Number.isFinite(entry.price) ? Number(effectivePrice(entry.price, commission).toFixed(PRICE_DECIMALS)) : null;
}

function termTestOf({ kind, words, titleWords, rank }: SearchTerm, { names, packs }: SearchSource): RowTest {
  if (kind === 'any') return (row) => hasWords(rowTextsOf(row, names).any, words);
  if (kind === 'title') return (row) => hasWords(rowTextsOf(row, names).title, words);
  if (kind === 'pack') {
    const found = findPacks(packs ?? [], words);
    return ({ cardId }) => cardId !== null && found.some(({ cardIds }) => cardIds.has(cardId));
  }
  return (row) => {
    const { name, title } = rowTextsOf(row, names);
    return hasWords(name, words) && hasWords(title, titleWords) && (rank === null || row.rank === rank);
  };
}

export function createSearchTest(searchKey: string, source: SearchSource): RowTest {
  const terms = termsOf(searchKey);
  const [added, leftOut] = [terms.added, terms.leftOut].map((kind) => kind.map((term) => termTestOf(term, source))) as [RowTest[], RowTest[]];
  return (row) => (added.length === 0 || added.some((test) => test(row))) && !leftOut.some((test) => test(row));
}

export function createRowFilter({ range, search, lock, shards }: ListFilters, source: ListSource): RowTest {
  const tests: RowTest[] = [];
  if (shards !== 'all') tests.push(({ isShard }) => isShard === (shards === 'shards'));
  if (lock !== 'all') tests.push(({ isLocked }) => isLocked === (lock === 'locked'));
  if (range !== null) tests.push((row) => isInRange(priceOf(row, source), range));
  if (search !== null) tests.push(createSearchTest(search, source));
  return (row) => tests.every((test) => test(row));
}
