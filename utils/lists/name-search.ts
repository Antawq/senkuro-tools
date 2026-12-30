import { normalizeText, searchWordsOf } from '../shared/card-search';
import type { Database } from '../shared/database';
import { writeAttribute } from '../shared/dom';

const SEARCH_ATTRIBUTE = 'data-senkutools-search';
const ENTERED_ATTRIBUTE = 'data-senkutools-search-entered';
const WORD_SEPARATOR = ' ';

export type NameFilter = (slug: string | null, siteNames: string | null) => boolean;

export const searchKeyOf = (query: string): string | null => searchWordsOf(query).join(WORD_SEPARATOR) || null;

export const readSearch = (toolbar: Element): string | null => toolbar.getAttribute(SEARCH_ATTRIBUTE);

export const writeSearch = (toolbar: Element, searchKey: string | null): void => writeAttribute(toolbar, SEARCH_ATTRIBUTE, searchKey);

export const isSearchEntered = (toolbar: Element): boolean => toolbar.hasAttribute(ENTERED_ATTRIBUTE);

export const writeSearchEntered = (toolbar: Element, isEntered: boolean): void => writeAttribute(toolbar, ENTERED_ATTRIBUTE, isEntered ? '' : null);

function searchTextOf(slug: string | null, siteNames: string | null, database: Database): string {
  const entry = slug === null ? undefined : database[slug];
  const sources = [entry?.name, entry?.manga, siteNames, slug?.replaceAll('-', WORD_SEPARATOR)];
  return normalizeText(sources.filter(Boolean).join(WORD_SEPARATOR));
}

export function createNameFilter(searchKey: string | null, database: Database): NameFilter {
  if (searchKey === null) return () => true;
  const words = searchKey.split(WORD_SEPARATOR);
  return (slug, siteNames) => {
    const text = searchTextOf(slug, siteNames, database);
    return words.every((word) => text.includes(word));
  };
}
