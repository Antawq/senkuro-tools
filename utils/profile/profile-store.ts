import { storage } from 'wxt/utils/storage';

import { MS_PER_DAY, MS_PER_MINUTE } from '../shared/time';
import { packCards, unpackCards, type UserCard } from './user-cards';

const CURRENT_MINUTES = 10;
const KEPT_DAYS = 30;
const KEPT_COLLECTIONS = 10;

export interface Collection {
  at: number;
  userId: string;
  cards: UserCard[];
  isOutdated?: boolean;
}

interface StoredCollection {
  at: number;
  userId: string;
  cards: unknown;
  isOutdated?: unknown;
  after?: unknown;
}

const COLLECTIONS = storage.defineItem<Record<string, unknown>>('local:profileCollections', { fallback: {} });

const isKept = (entry: unknown, now: number): entry is StoredCollection => {
  const { at, userId, cards, after } = (entry ?? {}) as Partial<StoredCollection>;
  const isWhole = Array.isArray(cards) && typeof after !== 'string';
  return typeof at === 'number' && typeof userId === 'string' && isWhole && now - at <= KEPT_DAYS * MS_PER_DAY;
};

export const isOld = ({ at, isOutdated }: Collection): boolean => isOutdated === true || Date.now() - at > CURRENT_MINUTES * MS_PER_MINUTE;

export async function readCollection(slug: string): Promise<Collection | null> {
  const entry = (await COLLECTIONS.getValue())[slug];
  if (!isKept(entry, Date.now())) return null;
  return { at: entry.at, userId: entry.userId, cards: unpackCards(entry.cards), ...(entry.isOutdated === true && { isOutdated: true }) };
}

export const warnStoreFailure = (error: unknown): null => {
  console.warn('SenkuTools: profile store', error);
  return null;
};

export async function outdateCollection(slug: string): Promise<void> {
  const collections = await COLLECTIONS.getValue();
  const entry = collections[slug];
  if (isKept(entry, Date.now())) await COLLECTIONS.setValue({ ...collections, [slug]: { ...entry, isOutdated: true } });
}

export async function saveCollection(slug: string, collection: Collection): Promise<void> {
  const now = Date.now();
  const others = Object.entries(await COLLECTIONS.getValue())
    .flatMap(([key, entry]): [string, StoredCollection][] => (key !== slug && isKept(entry, now) ? [[key, entry]] : []))
    .sort(([, one], [, other]) => other.at - one.at)
    .slice(0, KEPT_COLLECTIONS - 1);
  await COLLECTIONS.setValue({ ...Object.fromEntries(others), [slug]: { ...collection, cards: packCards(collection.cards) } });
}
