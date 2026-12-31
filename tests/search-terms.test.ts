import { describe, expect, it } from 'vitest';

import { matchesTerms, searchKeyOf, termsOf } from '../utils/lists/search-terms';

const isFound = (query: string, text: string): boolean => matchesTerms(termsOf(searchKeyOf(query) ?? ''), text);

describe('the key of a search', () => {
  it('is the same however the words are typed, and none when there are none', () => {
    expect(searchKeyOf('  Наруто   УЗУМАКИ ')).toBe('наруто узумаки');
    expect(searchKeyOf('Ёлка,  Луффи ,')).toBe('елка,луффи');
    expect(['', ' , ', ' + ', ' - ', '+ -'].map(searchKeyOf)).toEqual([null, null, null, null, null]);
  });

  it('is the same for a plus and a comma, and marks what is left out', () => {
    expect(searchKeyOf('Мэттью + Кагуя')).toBe(searchKeyOf('Мэттью, Кагуя'));
    expect(searchKeyOf('Мэттью + Кагуя - Акаги')).toBe('мэттью,кагуя,-акаги');
    expect(searchKeyOf('Мэттью -Акаги -Мусаши')).toBe('мэттью,-акаги,-мусаши');
    expect(searchKeyOf('-Акаги')).toBe('-акаги');
  });

  it.each(['-', '–', '—', '−'])('takes %s for a minus, since a phone puts its own dash', (dash) => {
    expect(searchKeyOf(`Мэттью ${dash} Акаги`)).toBe('мэттью,-акаги');
  });

  it('leaves a hyphen inside a word alone', () => {
    expect(searchKeyOf('Сэ-ра')).toBe('сэ-ра');
    expect(searchKeyOf('Ван-Пис - Луффи')).toBe('ван-пис,-луффи');
  });

  it('does not change while the sign is typed and no name follows it yet', () => {
    expect(['Мэттью', 'Мэттью ', 'Мэттью +', 'Мэттью + ', 'Мэттью -', 'Мэттью - '].map(searchKeyOf)).toEqual(Array.from({ length: 6 }, () => 'мэттью'));
  });
});

describe('a card and a search', () => {
  it('is found by any of the added names and by none of the left out ones', () => {
    expect(isFound('мэттью + кагуя', 'мэттью убийца питер')).toBe(true);
    expect(isFound('мэттью + кагуя', 'шиномия кагуя')).toBe(true);
    expect(isFound('мэттью + кагуя', 'акаги azur lane')).toBe(false);
    expect(isFound('azur lane - акаги', 'акаги azur lane')).toBe(false);
    expect(isFound('azur lane - акаги', 'мусаши azur lane')).toBe(true);
  });

  it('is found by everything but the left out names when nothing is added', () => {
    expect(isFound('- акаги', 'мусаши azur lane')).toBe(true);
    expect(isFound('- акаги', 'акаги azur lane')).toBe(false);
  });

  it('is left out only when all words of the left out name are there', () => {
    expect(isFound('кагуя - шиномия кагуя', 'шиномия кагуя')).toBe(false);
    expect(isFound('кагуя - шиномия кагуя', 'принцесса кагуя')).toBe(true);
  });
});
