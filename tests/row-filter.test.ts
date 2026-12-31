import { describe, expect, it } from 'vitest';

import { createRowFilter, priceOf } from '../utils/lists/row-filter';
import { searchKeyOf } from '../utils/shared/search-terms';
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

const PACK = { title: 'Сладость или гадость', text: 'trick or treat сладость или гадость', cardIds: new Set(['id-uzumaki-naruto-f', 'id-uchiha-sasuke-s']) };
const source = { database, names: namesOf(CARDS), packs: null, commission: false };

const fact = (slug: string | null, extra: Partial<RowFacts> = {}): RowFacts => ({
  slug,
  cardId: slug && `id-${slug}`,
  rank: slug?.split('-').at(-1)?.toUpperCase() ?? null,
  name: null,
  names: null,
  isShard: false,
  isLocked: false,
  ...extra,
});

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

  it('finds several characters at once, and leaves out the ones after a minus', () => {
    expect(search('узумаки, луффи')).toEqual([naruto, luffy]);
    expect(search('узумаки + луффи')).toEqual([naruto, luffy]);
    expect(search('наруто - узумаки')).toEqual([sasuke, shard]);
    expect(search('- наруто')).toEqual([luffy, stranger, nameless]);
  });

  it('knows the cards of a pack, whatever its other words, and leaves a card out of it', () => {
    const inPacks = {
      ...source,
      packs: [PACK, { title: 'Магические земли', text: 'магические земли magical lands', cardIds: new Set(['id-monkey-d-luffy-x']) }],
    };
    const shown = (query: string) => ROWS.filter(createRowFilter({ ...NO_FILTERS, search: searchKeyOf(query) }, inPacks));
    expect(shown('+ пак: Сладость или гадость')).toEqual([naruto, sasuke, shard]);
    expect(shown('+ пак: Сладость или гадость, - Учиха Саске (Наруто)')).toEqual([naruto]);
    expect(shown('пак: trick')).toEqual([naruto, sasuke, shard]);
    expect(shown('пак: сладость + луффи')).toEqual([naruto, sasuke, shard, luffy]);
    expect(shown('- пак: сладость')).toEqual([luffy, stranger, nameless]);
    expect(shown('пак: такого нет')).toEqual([]);
  });

  it('looks for a character by the name only, for a title by the title only, and for a card by its rank too', () => {
    expect(search('персонаж: наруто')).toEqual([naruto]);
    expect(search('тайтл: наруто')).toEqual([naruto, sasuke, shard]);
    expect(search('тайтл: луффи')).toEqual([]);
    expect(search('персонаж: учиха саске (наруто)')).toEqual([sasuke, shard]);
    expect(search('персонаж: учиха саске (ван-пис)')).toEqual([]);
    expect(search('карта: саске S')).toEqual([sasuke, shard]);
    expect(search('карта: саске F')).toEqual([]);
    expect(search('карта: саске')).toEqual([sasuke, shard]);
    expect(search('тайтл: наруто - карта: узумаки наруто F (Наруто)')).toEqual([sasuke, shard]);
    expect(search('персонаж: edward')).toEqual([stranger]);
  });

  it('leaves a card out only when all words of the name are there', () => {
    expect(search('наруто - учиха наруто')).toEqual([naruto]);
    expect(search('наруто - учиха луффи')).toEqual([naruto, sasuke, shard]);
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
