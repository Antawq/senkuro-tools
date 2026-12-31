import { describe, expect, it } from 'vitest';

import { createRowFilter, priceOf, searchKeyOf } from '../utils/lists/row-filter';
import { NO_FILTERS } from '../utils/lists/toolbar-filters';
import type { ListFilters } from '../utils/shared/list-filters';
import type { RowFacts } from '../utils/shared/list-signal';
import { databaseOf, namesOf } from './helpers/database';

const CARDS = {
  'uzumaki-naruto-f': { price: 1.5, name: 'Узумаки Наруто', rank: 'F', manga: 'Наруто' },
  'uchiha-sasuke-s': { price: 300, name: 'Учиха Саске', rank: 'S', manga: 'Наруто' },
  'monkey-d-luffy-x': { price: 1000, name: 'Луффи', rank: 'X', manga: 'Ван-Пис' },
};
const database = databaseOf(CARDS);

const source = { database, names: namesOf(CARDS), commission: false };

const fact = (slug: string | null, extra: Partial<RowFacts> = {}): RowFacts => ({ slug, names: null, isShard: false, isLocked: false, ...extra });

const naruto = fact('uzumaki-naruto-f', { isLocked: true });
const sasuke = fact('uchiha-sasuke-s');
const shard = fact('uchiha-sasuke-s', { isShard: true });
const luffy = fact('monkey-d-luffy-x');
const stranger = fact('edward-elric-a', { names: 'Edward Elric Эдвард Элрик' });
const nameless = fact(null);
const ROWS = [naruto, sasuke, shard, luffy, stranger, nameless];

const shownBy = (filters: Partial<ListFilters>): RowFacts[] => ROWS.filter(createRowFilter({ ...NO_FILTERS, ...filters }, source));

const search = (query: string): RowFacts[] => shownBy({ search: searchKeyOf(query) });

describe('the filter of a card list', () => {
  it('shows every row when nothing is asked', () => {
    expect(shownBy({})).toEqual(ROWS);
  });

  it('finds a card by its name, its title, its address and the names the site gives, whatever the case and the ё', () => {
    expect(search('САСКЕ')).toEqual([sasuke, shard]);
    expect(search('наруто узумаки')).toEqual([naruto]);
    expect(search('ван-пис')).toEqual([luffy]);
    expect(search('elric')).toEqual([stranger]);
    expect(search('эдвард')).toEqual([stranger]);
    expect(search('monkey d')).toEqual([luffy]);
    expect(search('никто')).toEqual([]);
  });

  it('finds several characters at once when their names are separated by commas', () => {
    expect(search('узумаки, луффи')).toEqual([naruto, luffy]);
    expect(search(' , саске,')).toEqual([sasuke, shard]);
  });

  it('keeps the prices in the range and leaves the cards without a price out', () => {
    expect(shownBy({ range: { min: 2, max: 300 } })).toEqual([sasuke, shard]);
  });

  it('tells locked cards and shards apart', () => {
    expect(shownBy({ lock: 'locked' })).toEqual([naruto]);
    expect(shownBy({ lock: 'unlocked' })).toEqual([sasuke, shard, luffy, stranger, nameless]);
    expect(shownBy({ shards: 'shards' })).toEqual([shard]);
    expect(shownBy({ shards: 'cards' })).toEqual([naruto, sasuke, luffy, stranger, nameless]);
  });

  it('shows only what passes every filter that is on', () => {
    expect(shownBy({ search: 'саске', shards: 'cards', lock: 'unlocked', range: { min: 100, max: null } })).toEqual([sasuke]);
    expect(shownBy({ search: 'саске', shards: 'cards', lock: 'locked' })).toEqual([]);
  });
});

describe('the words of a search', () => {
  it('are the same key however they are typed, and no key when there are none', () => {
    expect(searchKeyOf('  Наруто   УЗУМАКИ ')).toBe('наруто узумаки');
    expect(searchKeyOf('Ёлка,  Луффи ,')).toBe('елка,луффи');
    expect(searchKeyOf(' , ')).toBeNull();
    expect(searchKeyOf('')).toBeNull();
  });
});

describe('names that are read later', () => {
  it('finds by the address at once and by the Russian name when the names are there', () => {
    const shownWith = (query: string, names: typeof source.names | null) =>
      ROWS.filter(createRowFilter({ ...NO_FILTERS, search: searchKeyOf(query) }, { ...source, names }));
    expect(shownWith('луффи', null)).toEqual([]);
    expect(shownWith('luffy', null)).toEqual([luffy]);
    expect(shownWith('луффи', source.names)).toEqual([luffy]);
  });
});

describe('the price of a card', () => {
  it('takes the commission off, rounds as the badge does, and is none for a card the database does not know', () => {
    expect(priceOf(sasuke, { database, commission: true })).toBe(240);
    expect(priceOf(fact('x'), { database: databaseOf({ x: { price: 1.005, name: 'X', rank: 'F' } }), commission: false })).toBe(1);
    expect(priceOf(stranger, source)).toBeNull();
    expect(priceOf(nameless, source)).toBeNull();
  });
});
