import { beforeEach, describe, expect, it } from 'vitest';

import { changeFilters, clearFilters, filtersKeyOf, isFiltered, isSearchEntered, NO_FILTERS, readFilters } from '../utils/lists/toolbar-filters';

let toolbar: HTMLElement;

beforeEach(() => {
  toolbar = document.createElement('div');
});

describe('the filters of a toolbar', () => {
  it('are none on a toolbar nobody touched', () => {
    expect(readFilters(toolbar)).toEqual(NO_FILTERS);
    expect(isFiltered(toolbar)).toBe(false);
    expect(filtersKeyOf(NO_FILTERS)).toBeNull();
  });

  it('are read back as they were chosen, and a change of one keeps the others', () => {
    changeFilters(toolbar, { range: { min: 1.5, max: null }, search: '  Наруто  Узумаки ' });
    changeFilters(toolbar, { lock: 'unlocked', shards: 'cards' });
    expect(readFilters(toolbar)).toEqual({ range: { min: 1.5, max: null }, search: 'наруто узумаки', lock: 'unlocked', shards: 'cards' });
    changeFilters(toolbar, { range: null, lock: 'all' });
    expect(readFilters(toolbar)).toEqual({ ...NO_FILTERS, search: 'наруто узумаки', shards: 'cards' });
  });

  it('have one key for one question, whatever changed on the way to it', () => {
    changeFilters(toolbar, { search: 'саске' });
    const key = filtersKeyOf(readFilters(toolbar));
    changeFilters(toolbar, { lock: 'locked' });
    expect(filtersKeyOf(readFilters(toolbar))).not.toBe(key);
    changeFilters(toolbar, { lock: 'all', search: ' Саске' });
    expect(filtersKeyOf(readFilters(toolbar))).toBe(key);
  });

  it('do not count an entered search field without words, and forget it with the rest', () => {
    changeFilters(toolbar, { isSearchEntered: true });
    changeFilters(toolbar, { lock: 'locked' });
    expect(isSearchEntered(toolbar)).toBe(true);
    changeFilters(toolbar, { lock: 'all' });
    expect(isFiltered(toolbar)).toBe(false);
    clearFilters(toolbar);
    expect(isSearchEntered(toolbar)).toBe(false);
    expect(toolbar.attributes).toHaveLength(0);
  });

  it('are none when the page holds something that is not a choice', () => {
    toolbar.setAttribute('data-senkutools-lock', 'open');
    toolbar.setAttribute('data-senkutools-shards', 'all');
    toolbar.setAttribute('data-senkutools-price-range', '50:10');
    expect(readFilters(toolbar)).toEqual(NO_FILTERS);
  });
});
