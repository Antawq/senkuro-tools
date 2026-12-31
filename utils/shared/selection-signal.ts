import { readCardRow, SELECTED_ROW } from './card-rows';
import { defineSignal } from './signal';
import { decodeSafely } from './uri';

export interface KeptRowCount {
  count: number;
}

export const keptRowsSignal = defineSignal<KeptRowCount>('senkutools:kept-rows', ({ count }) =>
  typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? { count } : null
);

export interface WantedRows {
  keys: string[];
}

const isKeyList = (candidate: unknown): candidate is string[] => Array.isArray(candidate) && candidate.every((key) => typeof key === 'string');

export const wantedRowsSignal = defineSignal<WantedRows>('senkutools:wanted-rows', ({ keys }) => (isKeyList(keys) ? { keys } : null));

export const SELECTION_CHANGED_EVENT = 'senkutools:selection-changed';

export const selectionKeyOf = (slug: string | null, isShard: boolean): string => `${decodeSafely(slug ?? '')}:${Number(isShard)}`;

export const readSelectedKeys = (pageDocument: Document): string[] =>
  [...pageDocument.querySelectorAll(SELECTED_ROW)].map(readCardRow).map(({ slug, shard }) => selectionKeyOf(slug, shard));
