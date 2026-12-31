import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

import { isOld, outdateCollection, readCollection, saveCollection, type Collection } from '../utils/profile/profile-store';
import { MS_PER_DAY, MS_PER_MINUTE } from '../utils/shared/time';

const collection = (over: Partial<Collection> = {}): Collection => ({
  at: Date.now(),
  userId: 'u1',
  cards: [{ slug: 'a-a', quantity: 2, shard: true }],
  ...over,
});

const expired = () => Date.now() - 31 * MS_PER_DAY;

const storedSlugs = async () => Object.keys((await fakeBrowser.storage.local.get('profileCollections')).profileCollections as object);

beforeEach(() => {
  fakeBrowser.reset();
});

describe('profile store', () => {
  it('gives a saved collection back to any reader of extension storage', async () => {
    const saved = collection();
    await saveCollection('phaivroh', saved);
    expect(await readCollection('phaivroh')).toEqual(saved);
    expect(await readCollection('chu')).toBeNull();
  });

  it('keeps a collection for a month and calls it old after ten minutes', async () => {
    const minutesAgo = (minutes: number) => collection({ at: Date.now() - minutes * MS_PER_MINUTE });
    expect([minutesAgo(9), minutesAgo(11), collection({ isOutdated: true })].map(isOld)).toEqual([false, true, true]);
    await saveCollection('phaivroh', collection({ at: Date.now() - 29 * MS_PER_DAY }));
    expect(await readCollection('phaivroh')).not.toBeNull();
    await saveCollection('phaivroh', collection({ at: expired() }));
    expect(await readCollection('phaivroh')).toBeNull();
  });

  it('drops the expired collections of other profiles when it saves', async () => {
    await saveCollection('old', collection({ at: expired() }));
    await saveCollection('phaivroh', collection());
    expect(await storedSlugs()).toEqual(['phaivroh']);
  });

  it('keeps the ten collections counted last', async () => {
    for (let index = 0; index < 12; index++) await saveCollection(`user${index}`, collection({ at: Date.now() - (12 - index) * MS_PER_MINUTE }));
    expect((await storedSlugs()).toSorted()).toEqual(Array.from({ length: 10 }, (_, index) => `user${index + 2}`).toSorted());
  });

  it('ignores entries it cannot read', async () => {
    await fakeBrowser.storage.local.set({ profileCollections: { a: 5, b: { at: 'now' }, c: { at: Date.now() } } });
    expect(await Promise.all(['a', 'b', 'c'].map((slug) => readCollection(slug)))).toEqual([null, null, null]);
  });

  it('ignores a collection an older version left half read', async () => {
    const entry = { at: Date.now(), userId: 'u1', cards: [['a-a', 1, 0]], pages: 1 };
    await fakeBrowser.storage.local.set({ profileCollections: { half: { ...entry, after: 'c1' }, whole: { ...entry, after: null } } });
    expect(await readCollection('half')).toBeNull();
    expect((await readCollection('whole'))?.cards).toHaveLength(1);
  });

  it('marks one profile as outdated, keeps its cards and leaves the others alone', async () => {
    await saveCollection('phaivroh', collection());
    await saveCollection('chu', collection({ userId: 'u2' }));
    await outdateCollection('phaivroh');
    expect(await readCollection('phaivroh')).toEqual(collection({ at: expect.any(Number) as number, isOutdated: true }));
    expect((await readCollection('chu'))?.isOutdated).toBeUndefined();
  });

  it('has nothing to mark for a profile it never stored', async () => {
    await saveCollection('chu', collection());
    await outdateCollection('nobody');
    expect(await storedSlugs()).toEqual(['chu']);
  });
});
