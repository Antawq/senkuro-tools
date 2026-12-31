import { normalizeText, searchWordsOf } from './card-search';
import { RANK_ORDER } from './trade-value';

const WORD_SEPARATOR = ' ';
const TERM_SEPARATOR = ',';
const LEFT_OUT_MARK = '-';
const QUALIFIER_END = ':';
const SAME_CONTEXT_SIGN = ',';
const NEW_CONTEXT_SIGNS = ['+', ';'];
const LEFT_OUT_SIGN = /[-–—−]/;
const BEFORE_LEFT_OUT_SIGN = /[\s,+;]/;
const QUALIFIER = /^\s*([а-яa-z]+)\s*:/i;
const SIGNS_IN_WORDS = /[(),+;]/g;
const CYRILLIC_RANKS: ReadonlyMap<string, string> = new Map([
  ['а', 'a'],
  ['в', 'b'],
  ['с', 'c'],
  ['х', 'x'],
]);

export const QUALIFIER_WORDS = { character: 'персонаж', card: 'карта', pack: 'пак', title: 'тайтл' } as const;

export type QualifiedKind = keyof typeof QUALIFIER_WORDS;

export type TermKind = QualifiedKind | 'any';

export const QUALIFIED_KINDS = Object.keys(QUALIFIER_WORDS) as QualifiedKind[];

export interface TypedTerm {
  isLeftOut: boolean;
  contextKind: TermKind;
  start: number;
  end: number;
}

export interface SearchTerm {
  kind: TermKind;
  words: string[];
  titleWords: string[];
  rank: string | null;
}

export interface SearchTerms {
  added: SearchTerm[];
  leftOut: SearchTerm[];
}

function isSign(query: string, at: number): boolean {
  const sign = query.charAt(at);
  if (sign === SAME_CONTEXT_SIGN || NEW_CONTEXT_SIGNS.includes(sign)) return true;
  return LEFT_OUT_SIGN.test(sign) && (at === 0 || BEFORE_LEFT_OUT_SIGN.test(query.charAt(at - 1)));
}

function termAfter(query: string, at: number, previous: TypedTerm): TypedTerm {
  const sign = query.charAt(at);
  const range = { start: at + 1, end: query.length };
  if (sign !== SAME_CONTEXT_SIGN) return { isLeftOut: LEFT_OUT_SIGN.test(sign), contextKind: 'any', ...range };
  const { kind } = searchTermOf(query.slice(previous.start, at), previous.contextKind);
  return { isLeftOut: previous.isLeftOut, contextKind: kind, ...range };
}

export function typedTermsOf(query: string): TypedTerm[] {
  const terms: TypedTerm[] = [];
  let term: TypedTerm = { isLeftOut: false, contextKind: 'any', start: 0, end: query.length };
  for (let at = 0; at < query.length; at++) {
    const closing = query.charAt(at) === '(' ? query.indexOf(')', at) : -1;
    if (closing !== -1) at = closing;
    else if (isSign(query, at)) {
      terms.push({ ...term, end: at });
      term = termAfter(query, at, term);
    }
  }
  return [...terms, term];
}

export const typedTermAt = (query: string, caret: number): TypedTerm | undefined =>
  typedTermsOf(query).find(({ start, end }) => caret >= start && caret <= end);

const wordsOf = (text: string): string[] => searchWordsOf(text.replace(SIGNS_IN_WORDS, WORD_SEPARATOR));

function splitQualifier(text: string, contextKind: TermKind): { kind: TermKind; named: string } {
  const [prefix = '', word = ''] = QUALIFIER.exec(text) ?? [];
  const kind = QUALIFIED_KINDS.find((candidate) => QUALIFIER_WORDS[candidate] === normalizeText(word));
  return kind ? { kind, named: text.slice(prefix.length) } : { kind: contextKind, named: text };
}

export const hasQualifier = (text: string): boolean => splitQualifier(text, 'any').kind !== 'any';

function splitRank(words: string[]): { words: string[]; rank: string | null } {
  const last = words.length > 1 ? (words.at(-1) ?? '') : '';
  const letter = (CYRILLIC_RANKS.get(last) ?? last).toUpperCase();
  return RANK_ORDER.includes(letter) ? { words: words.slice(0, -1), rank: letter } : { words, rank: null };
}

export function searchTermOf(text: string, contextKind: TermKind = 'any'): SearchTerm {
  const { kind, named } = splitQualifier(text, contextKind);
  if (kind !== 'character' && kind !== 'card') return { kind, words: wordsOf(named), titleWords: [], rank: null };
  const opening = named.indexOf('(');
  const [name, title] = opening === -1 ? [named, ''] : [named.slice(0, opening), named.slice(opening)];
  const { words, rank } = kind === 'card' ? splitRank(wordsOf(name)) : { words: wordsOf(name), rank: null };
  return { kind, words, titleWords: wordsOf(title), rank };
}

function keyOfTerm({ kind, words, titleWords, rank }: SearchTerm): string | null {
  if (words.length + titleWords.length === 0) return null;
  const qualifier = kind === 'any' ? '' : `${QUALIFIER_WORDS[kind]}${QUALIFIER_END}`;
  const name = [...words, ...(rank ? [normalizeText(rank)] : [])].join(WORD_SEPARATOR);
  return `${qualifier}${name}${titleWords.length > 0 ? `(${titleWords.join(WORD_SEPARATOR)})` : ''}`;
}

export const searchKeyOf = (query: string): string | null =>
  typedTermsOf(query)
    .flatMap(({ isLeftOut, contextKind, start, end }) => {
      const key = keyOfTerm(searchTermOf(query.slice(start, end), contextKind));
      return key === null ? [] : [isLeftOut ? `${LEFT_OUT_MARK}${key}` : key];
    })
    .join(TERM_SEPARATOR) || null;

export function termsOf(searchKey: string): SearchTerms {
  const keys = searchKey.split(TERM_SEPARATOR).filter(Boolean);
  const isLeftOut = (key: string): boolean => key.startsWith(LEFT_OUT_MARK);
  return {
    added: keys.filter((key) => !isLeftOut(key)).map((key) => searchTermOf(key)),
    leftOut: keys.filter(isLeftOut).map((key) => searchTermOf(key.slice(LEFT_OUT_MARK.length))),
  };
}

export const hasTerm = (query: string, text: string): boolean => {
  const [key] = searchKeyOf(text)?.split(TERM_SEPARATOR) ?? [];
  const keys = searchKeyOf(query)?.split(TERM_SEPARATOR) ?? [];
  return keys.some((known) => known === key || known === `${LEFT_OUT_MARK}${key}`);
};

export const isQualified = (searchKey: string, kind?: QualifiedKind): boolean => {
  const { added, leftOut } = termsOf(searchKey);
  return [...added, ...leftOut].some((term) => (kind ? term.kind === kind : term.kind !== 'any'));
};

export const hasWords = (text: string, words: readonly string[]): boolean => words.every((word) => text.includes(word));
