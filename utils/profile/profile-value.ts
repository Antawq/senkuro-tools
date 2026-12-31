import { fetchProfileCards, fetchProfileUser } from './profile-cards';
import { isOld, outdateCollection, readCollection, saveCollection, warnStoreFailure, type Collection } from './profile-store';

export type ValueState =
  { name: 'uncounted' } | { name: 'counting'; loadedCount: number; isAgain: boolean } | { name: 'failed' } | { name: 'counted'; collection: Collection };

export interface ProfileValue {
  read: (slug: string) => ValueState | null;
  count: (slug: string) => void;
  outdate: (slug: string) => Promise<void>;
  stopCounting: () => void;
  leave: () => void;
}

interface Count {
  controller: AbortController;
  loadedCount: number;
}

async function readCurrent(slug: string): Promise<Collection | null> {
  const stored = await readCollection(slug).catch(warnStoreFailure);
  return stored && !isOld(stored) ? stored : null;
}

async function fetchCollection(slug: string, signal: AbortSignal, onProgress: (loadedCount: number) => void): Promise<Collection> {
  const at = Date.now();
  const user = await fetchProfileUser(slug, undefined, signal);
  if (!user) throw new Error(`no profile ${slug}`);
  return { at, userId: user.id, cards: await fetchProfileCards(user.id, { signal, onProgress }) };
}

export function createProfileValue(announce: () => void): ProfileValue {
  const collections = new Map<string, Collection | null>();
  const counts = new Map<string, Count>();
  const failed = new Set<string>();
  const reading = new Set<string>();

  const readStored = async (slug: string): Promise<void> => {
    if (reading.has(slug)) return;
    reading.add(slug);
    const stored = await readCollection(slug).catch(warnStoreFailure);
    reading.delete(slug);
    if (!collections.has(slug)) collections.set(slug, stored);
    announce();
  };

  const stop = (slug: string): void => {
    counts.get(slug)?.controller.abort();
    counts.delete(slug);
  };

  const collect = async (slug: string, count: Count): Promise<void> => {
    const { signal } = count.controller;
    const isCounted = Boolean(collections.get(slug));
    const known = isCounted ? null : await readCurrent(slug);
    const collection =
      known ??
      (await fetchCollection(slug, signal, (loadedCount) => {
        count.loadedCount = loadedCount;
        if (!signal.aborted) announce();
      }));
    if (signal.aborted) return;
    collections.set(slug, collection);
    if (!known) void saveCollection(slug, collection).catch(warnStoreFailure);
  };

  return {
    read(slug) {
      const count = counts.get(slug);
      const collection = collections.get(slug);
      if (count) return { name: 'counting', loadedCount: count.loadedCount, isAgain: Boolean(collection) };
      if (failed.has(slug)) return { name: 'failed' };
      if (collection) return { name: 'counted', collection };
      if (collection === null) return { name: 'uncounted' };
      void readStored(slug);
      return null;
    },
    count(slug) {
      if (counts.has(slug)) return;
      const count: Count = { controller: new AbortController(), loadedCount: 0 };
      counts.set(slug, count);
      failed.delete(slug);
      announce();
      void collect(slug, count)
        .catch((error: unknown) => {
          if (count.controller.signal.aborted) return;
          console.error('SenkuTools: profile value', error);
          failed.add(slug);
        })
        .finally(() => {
          if (counts.get(slug) !== count) return;
          counts.delete(slug);
          announce();
        });
    },
    async outdate(slug) {
      stop(slug);
      const collection = collections.get(slug);
      if (collection) collections.set(slug, { ...collection, isOutdated: true });
      announce();
      await outdateCollection(slug);
    },
    stopCounting: () => [...counts.keys()].forEach(stop),
    leave() {
      collections.clear();
      failed.clear();
    },
  };
}
