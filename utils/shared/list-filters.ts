import { isAppMounted } from './app-mounted';
import { canLeaveRowsOut } from './list-signal';
import { isGuardReady } from './refresh-signal';

export interface PriceRange {
  min: number | null;
  max: number | null;
}

export type LockView = 'all' | 'unlocked' | 'locked';

export type ShardView = 'all' | 'cards' | 'shards';

export interface ListFilters {
  range: PriceRange | null;
  search: string | null;
  lock: LockView;
  shards: ShardView;
}

export interface ListChange extends Partial<ListFilters> {
  isSearchEntered?: boolean;
}

export type ChangeList = (toolbar: Element, change: ListChange) => void;

export const canFilterLists = (pageDocument: Document): boolean => isAppMounted(pageDocument) && isGuardReady(pageDocument) && canLeaveRowsOut(pageDocument);
