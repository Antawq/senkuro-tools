import { normalizeText, searchWordsOf } from '../shared/card-search';
import { findPacks } from '../shared/card-packs';
import type { NameBook } from '../shared/card-tables';
import type { RowFacts } from '../shared/list-signal';
import type { TermSuggestion, TypedText } from '../shared/search-field';
import {
  hasQualifier,
  hasTerm,
  hasWords,
  QUALIFIED_KINDS,
  QUALIFIER_WORDS,
  searchKeyOf,
  searchTermOf,
  type QualifiedKind,
  type SearchTerm,
} from '../shared/search-terms';
import { createSearchTest, type SearchSource } from './row-filter';
import { rowTextsOf } from './row-texts';

const PLAIN_LIMIT = 6;
const QUALIFIED_LIMIT = 30;
const PACK_NOTE = 'Пак';
const SIGNS_IN_NAME = /[(),+;]/g;
const BRACKETS = /[()]/g;
const NEEDS_BRACKETS = /[,+;]|\s[-–—−]/;

const QUALIFIER_NOTES: Record<QualifiedKind, string> = {
  character: 'все ранги',
  card: 'имя и ранг',
  pack: 'карты из пака',
  title: 'карты из тайтла',
};

export interface SuggestionSource extends SearchSource {
  rows: readonly RowFacts[];
  isWhole: boolean;
}

interface NamedRow {
  row: RowFacts;
  name: string;
  title: string;
}

interface KnownRows {
  names: NameBook | null;
  named: NamedRow[];
}

type Suggest = (term: SearchTerm, source: SuggestionSource) => TermSuggestion[];

const knownByRows = new WeakMap<readonly RowFacts[], KnownRows>();

const withoutSigns = (text: string, signs: RegExp): string => text.replace(signs, ' ').replace(/\s+/g, ' ').trim();

const qualified = (kind: QualifiedKind, text: string): string => `${QUALIFIER_WORDS[kind]}: ${text}`;

function labelOf(name: string, title: string): string {
  const plainName = withoutSigns(name, SIGNS_IN_NAME);
  return title ? `${plainName} (${withoutSigns(title, BRACKETS)})` : plainName;
}

function namedRowsOf({ rows, names }: SuggestionSource): NamedRow[] {
  const known = knownByRows.get(rows);
  if (known?.names === names) return known.named;
  const named = rows.flatMap((row) => {
    const book = names?.get(row.slug ?? '');
    const name = row.name || book?.name.trim();
    return name ? [{ row, name, title: book?.manga.trim() ?? '' }] : [];
  });
  knownByRows.set(rows, { names, named });
  return named;
}

const oncePerTerm = (suggestions: TermSuggestion[]): TermSuggestion[] => {
  const byTerm = new Map<string, TermSuggestion>();
  for (const suggestion of suggestions) if (!byTerm.has(suggestion.term)) byTerm.set(suggestion.term, suggestion);
  return [...byTerm.values()];
};

function findNamed({ words, titleWords, rank }: SearchTerm, source: SuggestionSource): NamedRow[] {
  return namedRowsOf(source).filter(({ row }) => {
    const { name, title } = rowTextsOf(row, source.names);
    return hasWords(name, words) && hasWords(title, titleWords) && (rank === null || row.rank === rank);
  });
}

const suggestCharacters: Suggest = (term, source) =>
  oncePerTerm(findNamed(term, source).map(({ name, title }) => ({ name, note: title, term: qualified('character', labelOf(name, title)) })));

const suggestCards: Suggest = (term, source) =>
  oncePerTerm(
    findNamed(term, source).map(({ row, name, title }) => {
      const cardName = [name, row.rank].filter(Boolean).join(' ');
      return { name: cardName, note: title, term: qualified('card', labelOf(cardName, title)) };
    })
  );

const suggestTitles: Suggest = ({ words }, source) =>
  oncePerTerm(
    namedRowsOf(source).flatMap(({ title }) => {
      if (title === '' || !hasWords(normalizeText(title), words)) return [];
      const plainTitle = withoutSigns(title, BRACKETS);
      return [{ name: title, note: '', term: qualified('title', NEEDS_BRACKETS.test(plainTitle) ? `(${plainTitle})` : plainTitle) }];
    })
  );

const suggestPacks: Suggest = ({ kind, words }, { rows, packs }) => {
  const listed = new Set(rows.flatMap(({ cardId }) => cardId ?? []));
  return findPacks(packs ?? [], words).flatMap(({ title, cardIds }) => {
    const ownedCount = [...cardIds].filter((cardId) => listed.has(cardId)).length;
    if (ownedCount === 0) return [];
    const note = kind === 'pack' ? `${ownedCount} из ${cardIds.size}` : PACK_NOTE;
    return [{ name: title, note, term: qualified('pack', withoutSigns(title, SIGNS_IN_NAME)) }];
  });
};

function suggestQualifiers([start = '', ...rest]: readonly string[]): TermSuggestion[] {
  if (rest.length > 0) return [];
  return QUALIFIED_KINDS.filter((kind) => QUALIFIER_WORDS[kind].startsWith(start)).map((kind) => {
    const qualifier = `${QUALIFIER_WORDS[kind]}:`;
    return { name: qualifier, note: QUALIFIER_NOTES[kind], term: qualifier, isPart: true };
  });
}

const suggestAny: Suggest = (term, source) => {
  const { words } = term;
  if (words.length === 0) return suggestQualifiers(words);
  const found = namedRowsOf(source).filter(({ row }) => hasWords(rowTextsOf(row, source.names).any, words));
  const isByName = ({ row }: NamedRow): boolean => hasWords(rowTextsOf(row, source.names).name, words);
  const characters = [...found.filter(isByName), ...found.filter((named) => !isByName(named))];
  const named = oncePerTerm(characters.map(({ name, title }) => ({ name, note: title, term: labelOf(name, title) })));
  return [...suggestQualifiers(words), ...suggestPacks(term, source), ...named].slice(0, PLAIN_LIMIT);
};

const SUGGEST_BY_KIND: Record<QualifiedKind, Suggest> = {
  character: suggestCharacters,
  card: suggestCards,
  pack: suggestPacks,
  title: suggestTitles,
};

function sourceFor({ isLeftOut, rest }: TypedText, source: SuggestionSource): SuggestionSource {
  const restKey = isLeftOut ? searchKeyOf(rest) : null;
  return restKey === null ? source : { ...source, rows: source.rows.filter(createSearchTest(restKey, source)) };
}

function suggestQualified(kind: QualifiedKind, term: SearchTerm, { text, rest }: TypedText, source: SuggestionSource): TermSuggestion[] {
  const suggestions = SUGGEST_BY_KIND[kind](term, source)
    .filter((suggestion) => !hasTerm(rest, suggestion.term))
    .slice(0, QUALIFIED_LIMIT);
  if (hasQualifier(text)) return suggestions;
  if (suggestions.length === 0) return suggestQualifiers(term.words);
  return suggestions.map((suggestion) => ({ ...suggestion, term: suggestion.term.slice(qualified(kind, '').length) }));
}

export function suggestTerms(typedText: TypedText, wholeSource: SuggestionSource): TermSuggestion[] | null {
  const { text, contextKind } = typedText;
  const source = sourceFor(typedText, wholeSource);
  const term = searchTermOf(text, contextKind);
  const suggestions = term.kind === 'any' ? suggestAny(term, source) : suggestQualified(term.kind, term, typedText, source);
  const typed = searchWordsOf(text).join(' ');
  if (suggestions.some((suggestion) => !suggestion.isPart && normalizeText(suggestion.term) === typed)) return null;
  const isKnown = source.isWhole && (term.kind !== 'pack' || source.packs !== null);
  return suggestions.length > 0 || isKnown ? suggestions : null;
}
