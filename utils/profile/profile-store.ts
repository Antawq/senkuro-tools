import { storage } from 'wxt/utils/storage';

import { MS_PER_MINUTE } from '../shared/time';
import { packCards, unpackCards, type UserCard } from './user-cards';

const LIFETIME_MINUTES = 10;
const LIFETIME_MS = LIFETIME_MINUTES * MS_PER_MINUTE;

export interface Collection {
  at: number;
  userId: string;
  cards: UserCard[];
}

interface StoredCollection {
  at: number;
  userId: string;
  cards: unknown;
  after?: unknown;
}

const COLLECTIONS = storage.defineItem<Record<string, unknown>>('local:profileCollections', { fallback: {} });

const isFresh = (entry: unknown, now: number): entry is StoredCollection => {
  const { at, userId, cards, after } = (entry ?? {}) as Partial<StoredCollection>;
  const isWhole = Array.isArray(cards) && typeof after !== 'string';
  return typeof at === 'number' && typeof userId === 'string' && isWhole && now - at <= LIFETIME_MS;
};

export async function readCollection(slug: string): Promise<Collection | null> {
  const entry = (await COLLECTIONS.getValue())[slug];
  if (!isFresh(entry, Date.now())) return null;
  return { at: entry.at, userId: entry.userId, cards: unpackCards(entry.cards) };
}

export const warnStoreFailure = (error: unknown): null => {
  console.warn('SenkuTools: profile store', error);
  return null;
};

export async function forgetCollection(slug: string): Promise<void> {
  const kept = Object.entries(await COLLECTIONS.getValue()).filter(([key]) => key !== slug);
  await COLLECTIONS.setValue(Object.fromEntries(kept));
}

export async function saveCollection(slug: string, collection: Collection): Promise<void> {
  const now = Date.now();
  const kept = Object.entries(await COLLECTIONS.getValue()).filter(([key, entry]) => key !== slug && isFresh(entry, now));
  await COLLECTIONS.setValue({ ...Object.fromEntries(kept), [slug]: { ...collection, cards: packCards(collection.cards) } });
}
