import { searchWordsOf } from '../shared/card-search';

const WORD_SEPARATOR = ' ';
const TERM_SEPARATOR = ',';
const LEFT_OUT_MARK = '-';
const ADDED_SIGN = /[,+]/;
const LEFT_OUT_SIGN = /(?:^|\s)[-–—−]/;

export interface SearchTerms {
  added: string[][];
  leftOut: string[][];
}

const keyOfName = (name: string): string => searchWordsOf(name).join(WORD_SEPARATOR);

function keysOfPart(part: string): string[] {
  const [added = '', ...leftOut] = part.split(LEFT_OUT_SIGN).map(keyOfName);
  return [added, ...leftOut.map((name) => name && `${LEFT_OUT_MARK}${name}`)].filter(Boolean);
}

export const searchKeyOf = (query: string): string | null => query.split(ADDED_SIGN).flatMap(keysOfPart).join(TERM_SEPARATOR) || null;

export function termsOf(searchKey: string): SearchTerms {
  const terms = searchKey.split(TERM_SEPARATOR).filter(Boolean);
  const isLeftOut = (term: string): boolean => term.startsWith(LEFT_OUT_MARK);
  return {
    added: terms.filter((term) => !isLeftOut(term)).map((term) => term.split(WORD_SEPARATOR)),
    leftOut: terms.filter(isLeftOut).map((term) => term.slice(LEFT_OUT_MARK.length).split(WORD_SEPARATOR)),
  };
}

export function matchesTerms({ added, leftOut }: SearchTerms, text: string): boolean {
  const isNamed = (words: string[]): boolean => words.every((word) => text.includes(word));
  return (added.length === 0 || added.some(isNamed)) && !leftOut.some(isNamed);
}
