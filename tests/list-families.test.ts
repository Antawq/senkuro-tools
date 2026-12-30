import { describe, expect, it } from 'vitest';

import { cursorOf, familyIdOf, isEmptyFilter, listScopeOf, matchesFilters, withoutCursor, type Variables } from '../utils/inventory/list-families';

const card = (rank: string, { modifier = 0, animated = false, explicit = false }: { modifier?: number; animated?: boolean; explicit?: boolean } = {}) => ({
  modifier,
  card: { rank, animated, explicit },
});

const splitPicker: Variables = {
  userId: 'USER:1',
  after: null,
  rank: { include: [], exclude: ['F'] },
  color: { include: [] },
  modifier: { exclude: [1] },
  animated: false,
  explicit: null,
};
const profileGrid: Variables = { userId: 'USER:1' };

describe('family ids and cursors', () => {
  it('ignores the cursor and key order when naming a family', () => {
    expect(familyIdOf({ b: 1, a: 2, after: 'x' })).toBe(familyIdOf({ a: 2, b: 1, after: null }));
    expect(familyIdOf({ a: 1 })).not.toBe(familyIdOf({ a: 2 }));
    expect(withoutCursor({ userId: 'U1', after: 'c1' })).toEqual({ userId: 'U1' });
  });

  it('names a family of site-shaped variables the same whatever the order of keys inside its filters', () => {
    const grid = {
      userId: 'U1',
      orderField: 'CREATED_AT',
      orderDirection: 'DESC',
      rank: { include: [] },
      modifier: { include: [0] },
      animated: null,
      explicit: null,
    };
    const reordered = {
      explicit: null,
      animated: null,
      modifier: { include: [0] },
      rank: { include: [] },
      orderDirection: 'DESC',
      orderField: 'CREATED_AT',
      userId: 'U1',
    };
    expect(familyIdOf({ ...grid, after: 'c20' })).toBe(familyIdOf(reordered));
    expect(familyIdOf({ ...grid, modifier: { include: [1] } })).not.toBe(familyIdOf(grid));
    expect(familyIdOf({ userId: 'U1', modifier: { exclude: [0], include: [1] } })).toBe(familyIdOf({ modifier: { include: [1], exclude: [0] }, userId: 'U1' }));
  });

  it('reads non-empty string cursors and returns null otherwise', () => {
    expect(cursorOf({ after: 'c1' })).toBe('c1');
    expect(cursorOf({ after: '' })).toBeNull();
    expect(cursorOf({ after: null })).toBeNull();
    expect(cursorOf({ after: undefined })).toBeNull();
    expect(cursorOf({})).toBeNull();
  });

  it('treats null, undefined, and objects with only empty arrays or nulls as empty filters', () => {
    expect(isEmptyFilter(null)).toBe(true);
    expect(isEmptyFilter(undefined)).toBe(true);
    expect(isEmptyFilter({ include: [], exclude: null })).toBe(true);
    expect(isEmptyFilter({ start: 2 })).toBe(false);
    expect(isEmptyFilter({ include: ['RED'] })).toBe(false);
  });
});

describe('matchesFilters', () => {
  it('excludes a received F card from the split picker and keeps higher ranks regardless of sort field', () => {
    expect(matchesFilters(splitPicker, card('F'))).toBe('exclude');
    expect(matchesFilters(splitPicker, card('C'))).toBe('match');
    expect(matchesFilters({ ...splitPicker, orderField: 'RANK' }, card('C'))).toBe('match');
  });

  it('honours rank include as any-of and modifier include', () => {
    expect(matchesFilters({ rank: { include: ['S', 'A'] } }, card('B'))).toBe('exclude');
    expect(matchesFilters({ rank: { include: ['S', 'A'] } }, card('A'))).toBe('match');
    expect(matchesFilters({ modifier: { include: [1] } }, card('C'))).toBe('exclude');
  });

  it('keeps shards out where modifier 1 is excluded', () => {
    expect(matchesFilters(splitPicker, card('C', { modifier: 1 }))).toBe('exclude');
  });

  it('judges the animated and explicit flags of the card', () => {
    expect(matchesFilters({ animated: false }, card('C', { animated: true }))).toBe('exclude');
    expect(matchesFilters({ animated: true }, card('C'))).toBe('exclude');
    expect(matchesFilters({ explicit: false }, card('C', { explicit: true }))).toBe('exclude');
    expect(matchesFilters({ explicit: true }, card('C'))).toBe('exclude');
    expect(matchesFilters({ animated: null, explicit: null }, card('C'))).toBe('match');
  });

  it('treats null, missing and empty filters as no filter', () => {
    expect(matchesFilters({ rank: null, modifier: { include: [], exclude: [] }, color: { include: [] }, quantity: null }, card('F'))).toBe('match');
    expect(matchesFilters(profileGrid, card('F'))).toBe('match');
  });

  it('cannot judge filters the payload has no data for, nor an entry it cannot read', () => {
    expect(matchesFilters({ color: { include: ['RED'] } }, card('C'))).toBe('unknown');
    expect(matchesFilters({ wants: true }, card('C'))).toBe('unknown');
    expect(matchesFilters({ quantity: { min: 2 } }, card('C'))).toBe('unknown');
    expect(matchesFilters({}, {})).toBe('unknown');
    expect(matchesFilters({}, { card: {} })).toBe('unknown');
  });
});

describe('listScopeOf', () => {
  it('names the grid for a list that includes modifiers, a picker for one that excludes them, and nothing for the rest', () => {
    expect(listScopeOf({ userId: 'USER:1', modifier: { include: [0] } })).toBe('grid');
    expect(listScopeOf({ userId: 'USER:1', modifier: { exclude: [1] } })).toBe('picker');
    expect(listScopeOf(splitPicker)).toBe('picker');
    expect(listScopeOf(profileGrid)).toBeNull();
    expect(listScopeOf({ modifier: null })).toBeNull();
  });
});
