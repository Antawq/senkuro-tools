import { CARD_LINK, findShownName, slugFromHref } from './cards';
import type { Database } from './database';

interface CachedRowText {
  link: HTMLAnchorElement | null;
  href: string | null;
  shownName: string | null;
  hasEntry: boolean;
  text: string;
}

const cacheByDatabase = new WeakMap<Database, WeakMap<Element, CachedRowText>>();

export const normalizeText = (text: string): string => text.toLowerCase().replaceAll('ё', 'е');

export const searchWordsOf = (query: string): string[] => normalizeText(query).split(/\s+/).filter(Boolean);

function rowCacheOf(database: Database): WeakMap<Element, CachedRowText> {
  const existing = cacheByDatabase.get(database);
  if (existing) return existing;
  const created = new WeakMap<Element, CachedRowText>();
  cacheByDatabase.set(database, created);
  return created;
}

export function rowSearchText(row: Element, database: Database): string {
  const rowCache = rowCacheOf(database);
  const cached = rowCache.get(row);
  if (cached?.link && row.contains(cached.link) && (cached.link.getAttribute('href') ?? null) === cached.href) {
    if (cached.hasEntry && cached.shownName !== null) return cached.text;
    if (findShownName(cached.link) === cached.shownName) return cached.text;
  }
  const link = row.querySelector<HTMLAnchorElement>(CARD_LINK);
  const href = link?.getAttribute('href') ?? null;
  const slug = slugFromHref(href);
  const entry = slug ? database[slug] : undefined;
  const shownName = link ? findShownName(link) : null;
  const sources = [entry?.name, entry?.manga, shownName, slug?.replaceAll('-', ' ')];
  const text = normalizeText(sources.filter(Boolean).join(' '));
  rowCache.set(row, { link, href, shownName, hasEntry: entry !== undefined, text });
  return text;
}

export function isHiddenBySearch(words: readonly string[], row: Element, database: Database): boolean {
  if (words.length === 0) return false;
  const text = rowSearchText(row, database);
  return !words.every((word) => text.includes(word));
}
