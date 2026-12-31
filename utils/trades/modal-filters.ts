import { canFilterLists, type ChangeList, type LockView, type ShardView } from '../shared/list-filters';
import type { SearchFieldHost, SuggestTerms } from '../shared/search-field';
import { MODAL, PICKER, TOOLBAR, isPartnerStep, isUserCardsStep } from '../shared/trade-modal';
import { removeLockControl, syncLockControl } from './lock-filter';
import { removeSearchControl, syncSearchControl, type ModalSearchHost } from './modal-search';
import { canListShards, removeShardSwitch, syncShardSwitch } from './shard-switch';

interface WindowFilters {
  lock: LockView;
  shards: ShardView;
  query: string;
  isSearchOpen: boolean;
  hasSearchFailed: boolean;
}

export type ChosenFilters = Partial<Pick<WindowFilters, 'lock' | 'shards'>>;

export interface ModalFiltersHost {
  changeList: ChangeList;
  suggest: SuggestTerms;
  onChoose?: (toolbar: Element, chosen: ChosenFilters) => void;
}

interface FilteredWindow {
  modal: Element;
  toolbar: Element;
  picker: Element | null;
}

const NO_FILTERS: WindowFilters = { lock: 'all', shards: 'all', query: '', isSearchOpen: false, hasSearchFailed: false };

const filtersByModal = new WeakMap<Element, WindowFilters>();

const filtersOf = (modal: Element): WindowFilters => filtersByModal.get(modal) ?? NO_FILTERS;

const noteFilters = (modal: Element, patch: Partial<WindowFilters>): void => void filtersByModal.set(modal, { ...filtersOf(modal), ...patch });

function searchHostOf(
  { toolbar }: FilteredWindow,
  { changeList, suggest }: ModalFiltersHost,
  change: (patch: Partial<WindowFilters>) => void
): ModalSearchHost {
  const field: SearchFieldHost = {
    change: (query) => change({ query, hasSearchFailed: false }),
    retry: () => change({ hasSearchFailed: false }),
    enter: () => changeList(toolbar, { isSearchEntered: true }),
    leave: () => changeList(toolbar, { isSearchEntered: false }),
    suggest: (typed) => suggest(toolbar, typed),
  };
  return { ...field, toggle: (isSearchOpen) => change({ isSearchOpen }) };
}

function removeControls({ toolbar, picker }: FilteredWindow): void {
  removeLockControl(toolbar);
  removeSearchControl(toolbar);
  if (picker) removeShardSwitch(picker);
}

function syncWindow(filtered: FilteredWindow, host: ModalFiltersHost): void {
  const { modal, toolbar, picker } = filtered;
  if (!isUserCardsStep(modal) || !canFilterLists(toolbar.ownerDocument)) return removeControls(filtered);
  const change = (patch: Partial<WindowFilters>): void => {
    noteFilters(modal, patch);
    syncWindow(filtered, host);
  };
  const choose = (chosen: ChosenFilters): void => {
    change(chosen);
    host.onChoose?.(toolbar, chosen);
  };
  const { lock, shards, query, isSearchOpen, hasSearchFailed } = filtersOf(modal);
  const canLock = isPartnerStep(modal);
  const canSwitch = shards !== 'all' || canListShards(modal);
  if (canLock) syncLockControl(toolbar, lock, (nextLock) => choose({ lock: nextLock }));
  else removeLockControl(toolbar);
  syncSearchControl(toolbar, { query, isOpen: isSearchOpen, hasFailed: hasSearchFailed }, searchHostOf(filtered, host, change));
  if (picker && canSwitch) syncShardSwitch(picker, shards, (nextShards) => choose({ shards: nextShards }));
  else if (picker) removeShardSwitch(picker);
  host.changeList(toolbar, { search: hasSearchFailed ? null : query, lock: canLock ? lock : 'all', shards: canSwitch ? shards : 'all' });
}

export function syncModalFilters(pageDocument: Document, host: ModalFiltersHost): void {
  for (const modal of pageDocument.querySelectorAll(MODAL)) {
    const toolbar = modal.querySelector(TOOLBAR);
    if (toolbar) syncWindow({ modal, toolbar, picker: modal.querySelector(PICKER) }, host);
  }
}

export function createModalFilters(host: ModalFiltersHost) {
  const changeWindow = (toolbar: Element, patchOf: (filters: WindowFilters) => Partial<WindowFilters>): void => {
    const modal = toolbar.closest(MODAL);
    if (!modal) return;
    noteFilters(modal, patchOf(filtersOf(modal)));
    syncModalFilters(toolbar.ownerDocument, host);
  };
  return {
    sync: () => syncModalFilters(document, host),
    restore: (toolbar: Element, chosen: ChosenFilters) => changeWindow(toolbar, () => chosen),
    fail: (toolbar: Element) => changeWindow(toolbar, ({ query }) => ({ lock: 'all', shards: 'all', hasSearchFailed: query !== '' })),
  };
}
