import { normalizeText } from '../shared/card-search';
import type { NameBook } from '../shared/card-tables';
import type { RowFacts } from '../shared/list-signal';

const SEPARATOR = ' ';

export interface RowTexts {
  name: string;
  title: string;
  any: string;
}

interface KnownTexts {
  names: NameBook | null;
  texts: RowTexts;
}

const textsByRow = new WeakMap<RowFacts, KnownTexts>();

const join = (...parts: (string | null | undefined)[]): string => normalizeText(parts.filter(Boolean).join(SEPARATOR));

export function rowTextsOf(row: RowFacts, names: NameBook | null): RowTexts {
  const known = textsByRow.get(row);
  if (known?.names === names) return known.texts;
  const book = names?.get(row.slug ?? '');
  const texts = {
    name: join(book?.name, row.names),
    title: join(book?.manga),
    any: join(book?.name, book?.manga, row.names, row.slug?.replaceAll('-', SEPARATOR)),
  };
  textsByRow.set(row, { names, texts });
  return texts;
}
