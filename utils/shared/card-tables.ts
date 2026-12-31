export interface CardEntry {
  price: number;
  rank: string;
}

export interface CardNames {
  name: string;
  manga: string;
}

export interface Database {
  find: (slug: string) => CardEntry | undefined;
}

export type NameBook = ReadonlyMap<string, CardNames>;

export type SourceCards = Readonly<Record<string, CardEntry & CardNames>>;

const LINE_END = '\n';
const FIELD_SEPARATOR = ' ';
const SLUG_SEPARATOR = '-';

const rankInSlug = (slug: string): string => slug.slice(slug.lastIndexOf(SLUG_SEPARATOR) + 1).toUpperCase();

const toLine = ([slug, { price, rank }]: [string, CardEntry]): string =>
  [slug, String(price), ...(rank === rankInSlug(slug) ? [] : [rank])].join(FIELD_SEPARATOR);

export const packPrices = (cards: SourceCards): string => Object.entries(cards).map(toLine).sort().join(LINE_END);

export function packNames(cards: SourceCards): string {
  const namesByTitle: Record<string, Record<string, string>> = {};
  for (const [slug, { name, manga }] of Object.entries(cards)) (namesByTitle[manga] ??= {})[slug] = name;
  return JSON.stringify(namesByTitle);
}

function findLine(table: string, slug: string): string | null {
  let low = 0;
  let high = table.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    const start = middle === 0 ? 0 : table.lastIndexOf(LINE_END, middle - 1) + 1;
    const nextEnd = table.indexOf(LINE_END, middle);
    const end = nextEnd === -1 ? table.length : nextEnd;
    const lineSlug = table.slice(start, table.indexOf(FIELD_SEPARATOR, start));
    if (lineSlug === slug) return table.slice(start, end);
    if (lineSlug < slug) low = end + 1;
    else high = start;
  }
  return null;
}

function readEntry(table: string, slug: string): CardEntry | undefined {
  const [, price, rank = rankInSlug(slug)] = findLine(table, slug)?.split(FIELD_SEPARATOR) ?? [];
  return price === undefined ? undefined : { price: Number(price), rank };
}

export function createDatabase(table: string): Database {
  const entries = new Map<string, CardEntry | undefined>();
  return {
    find(slug) {
      if (!entries.has(slug)) entries.set(slug, readEntry(table, slug));
      return entries.get(slug);
    },
  };
}

export function createNameBook(namesByTitle: Readonly<Record<string, Readonly<Record<string, string>>>>): NameBook {
  const names = new Map<string, CardNames>();
  for (const [manga, titleNames] of Object.entries(namesByTitle)) {
    for (const [slug, name] of Object.entries(titleNames)) names.set(slug, { name, manga });
  }
  return names;
}
