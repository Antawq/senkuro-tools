import { describe, expect, it } from 'vitest';

import { suggestTerms, type SuggestionSource } from '../utils/lists/search-suggestions';
import type { RowFacts } from '../utils/shared/list-signal';
import { createRowFilter } from '../utils/lists/row-filter';
import { NO_FILTERS } from '../utils/lists/toolbar-filters';
import { searchKeyOf } from '../utils/shared/search-terms';
import { databaseOf, namesOf } from './helpers/database';

const rowOf = (slug: string, name: string | null = null): RowFacts => ({
  slug,
  cardId: `id-${slug}`,
  rank: slug.split('-').at(-1)?.toUpperCase() ?? null,
  name,
  names: name,
  isShard: false,
  isLocked: false,
});

const names = namesOf({
  'gi-flins-b': { price: 1, rank: 'B', name: 'Флинс', manga: 'Genshin Impact' },
  'gi-flins-c': { price: 1, rank: 'C', name: 'Флинс', manga: 'Genshin Impact' },
  'kwk-kaguya-b': { price: 1, rank: 'B', name: 'Шиномия Кагуя', manga: 'Госпожа Кагуя: в любви как на войне' },
  'kwk-chika-b': { price: 1, rank: 'B', name: 'Чика Фудзивара', manga: 'Госпожа Кагуя: в любви как на войне' },
  'tr-ellen-f': { price: 1, rank: 'F', name: 'Лианстер, Эллен', manga: 'Рыцарь (том - 1)' },
  'x-pak-sihu-f': { price: 1, rank: 'F', name: 'Пак Сиху', manga: '' },
  'other-one-f': { price: 1, rank: 'F', name: 'Чужая', manga: '' },
});
const packs = [
  { title: 'Сладость или гадость', text: 'trick or treat сладость или гадость', cardIds: new Set(['id-gi-flins-b']) },
  { title: 'Магические земли', text: 'magical lands магические земли', cardIds: new Set(['id-kwk-chika-b']) },
  { title: 'Новогоднее настроение', text: 'new year spirit новогоднее настроение', cardIds: new Set(['id-nobody-has']) },
];
const rows = ['gi-flins-b', 'gi-flins-c', 'kwk-chika-b', 'kwk-kaguya-b', 'tr-ellen-f', 'x-pak-sihu-f']
  .map((slug) => rowOf(slug))
  .concat(rowOf('zzz-jane-doe-b', 'Джейн Доу'));

const suggest = (text: string, source: Partial<SuggestionSource> = {}) =>
  suggestTerms({ text, isLeftOut: false, contextKind: 'any', rest: '' }, { rows, isWhole: true, names, packs, ...source });
const termsFor = (text: string) => suggest(text)?.map(({ term }) => term) ?? null;

describe('what a search suggests', () => {
  it('is a character of the list once, with the title, ready to be put into the search', () => {
    expect(suggest('флин')).toEqual([{ name: 'Флинс', note: 'Genshin Impact', term: 'Флинс (Genshin Impact)' }]);
    expect(termsFor('чужая')).toEqual([]);
  });

  it('is first the characters called so, then the ones whose title says so', () => {
    expect(suggest('кагуя')?.map(({ name }) => name)).toEqual(['Шиномия Кагуя', 'Чика Фудзивара']);
  });

  it('is a character the database does not know yet, under the name the site gives', () => {
    expect(suggest('джейн')).toEqual([{ name: 'Джейн Доу', note: '', term: 'Джейн Доу' }]);
    expect(suggest('джейн', { names: null })).toHaveLength(1);
  });

  it('names a character the way the card does, not the way an older database does, and finds it by both', () => {
    const renamed = { rows: [rowOf('gi-flins-b', 'Флинс Керн')] };
    expect(suggest('флинс', renamed)).toEqual([{ name: 'Флинс Керн', note: 'Genshin Impact', term: 'Флинс Керн (Genshin Impact)' }]);
  });

  it('is a pack this list has cards of', () => {
    expect(suggest('слад')).toEqual([{ name: 'Сладость или гадость', note: 'Пак', term: 'пак: Сладость или гадость' }]);
    expect(termsFor('настроение')).toEqual([]);
    expect(suggest('слад', { packs: null })).toEqual([]);
    expect(suggest('пак: слад', { packs: null })).toBeNull();
  });

  it('is every pack after the word for it, and the people called so without a colon', () => {
    expect(termsFor('пак:')).toEqual(['пак: Сладость или гадость', 'пак: Магические земли']);
    expect(suggest('пак: земли')).toEqual([{ name: 'Магические земли', note: '1 из 1', term: 'пак: Магические земли' }]);
    expect(termsFor('пак')).toEqual(['пак:', 'Пак Сиху']);
  });

  it('puts no sign of a search into the words it suggests', () => {
    expect(termsFor('эллен')).toEqual(['Лианстер Эллен (Рыцарь том - 1)']);
  });

  it('is what can be asked for while nothing is typed after a sign, or the word for it is begun', () => {
    expect(termsFor(' ')).toEqual(['персонаж:', 'карта:', 'пак:', 'тайтл:']);
    expect(suggest('перс')).toEqual([{ name: 'персонаж:', note: 'все ранги', term: 'персонаж:', isPart: true }]);
  });

  it('is every character, card or title of the list once its word is there, and fewer with every letter', () => {
    expect(suggest('персонаж:')?.map(({ name }) => name)).toEqual(['Флинс', 'Чика Фудзивара', 'Шиномия Кагуя', 'Лианстер, Эллен', 'Пак Сиху', 'Джейн Доу']);
    expect(termsFor('персонаж: кагуя')).toEqual(['персонаж: Шиномия Кагуя (Госпожа Кагуя: в любви как на войне)']);
    expect(suggest('карта: фл')).toEqual([
      { name: 'Флинс B', note: 'Genshin Impact', term: 'карта: Флинс B (Genshin Impact)' },
      { name: 'Флинс C', note: 'Genshin Impact', term: 'карта: Флинс C (Genshin Impact)' },
    ]);
    expect(termsFor('карта: флинс c')).toEqual(['карта: Флинс C (Genshin Impact)']);
    expect(termsFor('тайтл:')).toEqual(['тайтл: Genshin Impact', 'тайтл: Госпожа Кагуя: в любви как на войне', 'тайтл: (Рыцарь том - 1)']);
  });

  it('is only what the rest of the search shows when it is to be left out', () => {
    const leaveOut = (rest: string) =>
      suggestTerms({ text: 'персонаж:', isLeftOut: true, contextKind: 'any', rest }, { rows, isWhole: true, names, packs })?.map(({ name }) => name);
    expect(leaveOut('+ пак: Сладость или гадость, - ')).toEqual(['Флинс']);
    expect(leaveOut('+ тайтл: Кагуя - Чика - ')).toEqual(['Шиномия Кагуя']);
    expect(leaveOut('- ')).toHaveLength(6);
  });

  it('goes on with the same kind after a comma, without repeating the word for it', () => {
    const next = (text: string, contextKind: 'pack' | 'card') =>
      suggestTerms({ text, isLeftOut: false, contextKind, rest: '' }, { rows, isWhole: true, names, packs })?.map(({ term }) => term) ?? null;
    expect(next(' ', 'pack')).toEqual(['Сладость или гадость', 'Магические земли']);
    expect(next(' фл', 'card')).toEqual(['Флинс B (Genshin Impact)', 'Флинс C (Genshin Impact)']);
    expect(next(' Магические земли', 'pack')).toBeNull();
    expect(next(' персонаж: чика', 'pack')).toEqual(['персонаж: Чика Фудзивара (Госпожа Кагуя: в любви как на войне)']);
    expect(next(' перс', 'pack')).toEqual(['персонаж:']);
  });

  it('does not offer again what the search already names', () => {
    const next = suggestTerms(
      { text: ' ', isLeftOut: false, contextKind: 'pack', rest: '+ пак: Сладость или гадость,' },
      { rows, isWhole: true, names, packs }
    );
    expect(next?.map(({ term }) => term)).toEqual(['Магические земли']);
  });

  it('is silent once the suggested words are there', () => {
    for (const text of [' Флинс (Genshin Impact)', 'пак: Сладость или гадость', 'карта: Флинс B (Genshin Impact)', 'тайтл: Genshin Impact'])
      expect(suggest(text)).toBeNull();
  });

  it('is known to be nothing only when the whole list was read', () => {
    expect(suggest('чужая')).toEqual([]);
    expect(suggest('чужая', { isWhole: false })).toBeNull();
  });

  it('finds again what it suggested', () => {
    const texts = ['персонаж:', 'карта:', 'тайтл:', 'пак:', 'флин', 'эллен'].flatMap((text) => termsFor(text) ?? []);
    const source = { database: databaseOf({}), names, packs, commission: false };
    const lost = texts.filter((text) => !rows.some(createRowFilter({ ...NO_FILTERS, search: searchKeyOf(text) }, source)));
    expect(texts.length).toBeGreaterThan(10);
    expect(lost).toEqual([]);
  });
});
