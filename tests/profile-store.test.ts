import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

import { forgetCollection, readCollection, saveCollection, type Collection } from '../utils/profile/profile-store';
import { MS_PER_MINUTE } from '../utils/shared/time';

const collection = (over: Partial<Collection> = {}): Collection => ({
  at: Date.now(),
  userId: 'u1',
  cards: [{ slug: 'a-a', quantity: 2, shard: true }],
  ...over,
});

const stale = () => Date.now() - 11 * MS_PER_MINUTE;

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

  it('forgets a collection started more than ten minutes ago', async () => {
    await saveCollection('phaivroh', collection({ at: stale() }));
    expect(await readCollection('phaivroh')).toBeNull();
  });

  it('drops the expired collections of other profiles when it saves', async () => {
    await saveCollection('old', collection({ at: stale() }));
    await saveCollection('phaivroh', collection());
    const { profileCollections } = await fakeBrowser.storage.local.get('profileCollections');
    expect(Object.keys(profileCollections as object)).toEqual(['phaivroh']);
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

  it('forgets one profile, whatever its state, and keeps the others', async () => {
    await saveCollection('phaivroh', collection());
    await saveCollection('chu', collection({ userId: 'u2' }));
    await forgetCollection('phaivroh');
    expect(await readCollection('phaivroh')).toBeNull();
    expect(await readCollection('chu')).toEqual(expect.objectContaining({ userId: 'u2' }));
    const { profileCollections } = await fakeBrowser.storage.local.get('profileCollections');
    expect(Object.keys(profileCollections as object)).toEqual(['chu']);
  });

  it('has nothing to forget for a profile it never stored, and leaves the rest as it was', async () => {
    await forgetCollection('nobody');
    expect(await readCollection('nobody')).toBeNull();
    await saveCollection('chu', collection());
    await forgetCollection('nobody');
    expect(await readCollection('chu')).not.toBeNull();
  });
});
