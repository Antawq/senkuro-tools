import { describe, expect, it } from 'vitest';

import { emptyTextOf } from '../utils/lists/empty-note';
import { NO_FILTERS } from '../utils/lists/toolbar-filters';

describe('the text of an empty list', () => {
  it('names the filter that left nothing, the narrowest one first', () => {
    const range = { min: 1, max: null };
    expect(emptyTextOf({ range, search: 'x', lock: 'locked', shards: 'cards' })).toBe('Персонаж не найден');
    expect(emptyTextOf({ range, search: 'x,-пак:y', lock: 'locked', shards: 'cards' })).toBe('Карты не найдены');
    expect(emptyTextOf({ range, search: null, lock: 'locked', shards: 'cards' })).toBe('Нет карт в этом диапазоне цен');
    expect(emptyTextOf({ ...NO_FILTERS, lock: 'unlocked', shards: 'cards' })).toBe('Нет доступных карт (все заблокированы)');
    expect(emptyTextOf({ ...NO_FILTERS, lock: 'locked' })).toBe('Нет заблокированных карт');
    expect(emptyTextOf({ ...NO_FILTERS, shards: 'cards' })).toBe('Нет карт');
    expect(emptyTextOf({ ...NO_FILTERS, shards: 'shards' })).toBe('Нет осколков');
  });

  it('leaves the empty list of the site to the site when nothing is filtered', () => {
    expect(emptyTextOf(NO_FILTERS)).toBeNull();
  });
});
