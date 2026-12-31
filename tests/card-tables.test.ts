import { describe, expect, it } from 'vitest';

import { createDatabase, createNameBook, packNames, packPrices } from '../utils/shared/card-tables';

const CARDS = {
  'zeta-s': { price: 300, name: 'Зета', rank: 'S', manga: 'Наруто' },
  'alpha-f': { price: 1.25, name: 'Альфа', rank: 'F', manga: 'Наруто' },
  'alpha-f-plus': { price: 2, name: 'Альфа Плюс', rank: 'F', manga: 'Ван-Пис' },
  alpha: { price: 9, name: '', rank: 'D', manga: '' },
};

describe('the table of prices', () => {
  it('is sorted lines of the slug and the price, with the rank only where the slug does not say it', () => {
    expect(packPrices(CARDS)).toBe(['alpha 9 D', 'alpha-f 1.25', 'alpha-f-plus 2 F', 'zeta-s 300'].join('\n'));
  });

  it('finds every card of the table and nothing else', () => {
    const database = createDatabase(packPrices(CARDS));
    const found = Object.keys(CARDS).map((slug) => [slug, database.find(slug)]);
    expect(found).toEqual(Object.entries(CARDS).map(([slug, { price, rank }]) => [slug, { price, rank }]));
    const strangers = ['', 'a', 'alph', 'alpha-', 'alpha-f-', 'beta-f', 'zeta-s ', 'zz', '300', 'alpha 9'];
    expect(strangers.filter((slug) => database.find(slug))).toEqual([]);
  });

  it.each([1, 2, 3, 4, 5, 8, 100, 257])('finds each of %i cards', (count) => {
    const cards = Object.fromEntries(
      Array.from({ length: count }, (_, index) => [`card-${index}-${'x'.repeat(index % 7)}-a`, { price: index, name: '', rank: 'A', manga: '' }])
    );
    const database = createDatabase(packPrices(cards));
    expect(Object.keys(cards).map((slug) => database.find(slug)?.price)).toEqual(Object.values(cards).map(({ price }) => price));
    expect(database.find('card-0')).toBeUndefined();
  });

  it('answers the same entry for the same card', () => {
    const database = createDatabase(packPrices(CARDS));
    expect(database.find('zeta-s')).toBe(database.find('zeta-s'));
  });

  it('keeps a price that is not a number apart from a price of zero', () => {
    const table = packPrices({ 'broken-f': { ...CARDS.alpha, price: null as unknown as number }, 'free-f': { ...CARDS.alpha, price: 0 } });
    const database = createDatabase(table);
    expect([database.find('broken-f')?.price, database.find('free-f')?.price]).toEqual([Number.NaN, 0]);
  });

  it('finds nothing in an empty table', () => {
    expect(createDatabase('').find('zeta-s')).toBeUndefined();
  });
});

describe('the book of names', () => {
  it('writes a title once and gives every card its name and title back', () => {
    const packed = packNames(CARDS);
    expect(packed.split('Наруто')).toHaveLength(2);
    const names = createNameBook(JSON.parse(packed) as Record<string, Record<string, string>>);
    expect(Object.keys(CARDS).map((slug) => [slug, names.get(slug)])).toEqual(Object.entries(CARDS).map(([slug, { name, manga }]) => [slug, { name, manga }]));
  });
});
