import { BADGE_OWN_NODES } from '../shared/badge-nodes';
import { CARD_ROW_CLASS } from '../shared/cards';
import { childWithClass, element, writeAttribute } from '../shared/dom';
import { canFilterLists } from '../shared/list-filters';
import { FILTER_EMPTY_CLASS, MODAL_FILTER_NODES } from '../shared/modal-filter-nodes';
import { isListComplete, retriggerPaging } from '../shared/paging-sentinel';
import { PRICE_FILTER_NODES } from '../shared/price-filter-nodes';
import type { ListSearch } from '../shared/search-field';
import { MODAL, PICKER, RESULTS_CLASS, TOOLBAR, isPartnerStep, isUserCardsStep } from '../shared/trade-modal';
import { EMPTY_LOCK_TEXTS, isHiddenByLock, removeLockControl, syncLockControl, type LockView } from './lock-filter';
import { MODAL_REFRESH_CLASS } from './modal-refresh';
import { removeSearchControl, syncSearchControl } from './modal-search';
import { createFrameWatcher, createMutationFilter } from './mutation-watcher';
import { isShardHidden, SHARD_NOTE_CLASS } from './shard-switch';

const FILTERED_ATTRIBUTE = 'data-senkutools-filtered';
const OWN_NODES = `${MODAL_FILTER_NODES}, .${MODAL_REFRESH_CLASS}, ${PRICE_FILTER_NODES}, ${BADGE_OWN_NODES}`;

interface ModalFilters {
  lock: LockView;
  query: string;
  isSearchOpen: boolean;
  hasSearchFailed: boolean;
}

export type LockSelect = (toolbar: Element, lock: LockView) => void;

export interface ModalFiltersHost {
  listSearch: ListSearch;
  onLockChange?: LockSelect;
}

export interface ModalFiltersWatcherHost extends ModalFiltersHost {
  nextFrame: (run: () => void) => void;
}

const NO_FILTERS: ModalFilters = { lock: 'all', query: '', isSearchOpen: false, hasSearchFailed: false };

const filtersByModal = new WeakMap<Element, ModalFilters>();

const filtersOf = (modal: Element): ModalFilters => ({ ...NO_FILTERS, ...filtersByModal.get(modal) });

const changeFilters = (modal: Element, patch: Partial<ModalFilters>): void => void filtersByModal.set(modal, { ...filtersOf(modal), ...patch });

const rowLockOf = (modal: Element, filters: ModalFilters): LockView => (isPartnerStep(modal) ? filters.lock : 'all');

function syncNote(picker: HTMLElement, results: Element | undefined, text: string | null): void {
  const note = childWithClass(picker, FILTER_EMPTY_CLASS);
  if (!results || text === null) return note?.remove();
  if (!note) return results.after(element('div', FILTER_EMPTY_CLASS, text));
  if (note.textContent !== text) note.textContent = text;
  if (results.nextElementSibling !== note) results.after(note);
}

function isEmptyByFilters(picker: Element, results: Element, rows: readonly Element[]): boolean {
  const isFiltered = (row: Element) => row.hasAttribute(FILTERED_ATTRIBUTE);
  return (
    rows.some(isFiltered) &&
    rows.every((row) => isFiltered(row) || isShardHidden(picker, row)) &&
    isListComplete(results) &&
    childWithClass(picker, SHARD_NOTE_CLASS) === undefined
  );
}

function clearRows(results: Element): void {
  for (const row of results.querySelectorAll(`:scope > [${FILTERED_ATTRIBUTE}]`)) row.removeAttribute(FILTERED_ATTRIBUTE);
}

function syncRows(modal: Element, picker: HTMLElement, filters: ModalFilters): void {
  const results = childWithClass(picker, RESULTS_CLASS);
  const lock = rowLockOf(modal, filters);
  if (!results || lock === 'all') {
    if (results) clearRows(results);
    return syncNote(picker, results, null);
  }
  const rows = [...results.querySelectorAll(`:scope > .${CARD_ROW_CLASS}`)];
  for (const row of rows) writeAttribute(row, FILTERED_ATTRIBUTE, isHiddenByLock(lock, row) ? '' : null);
  syncNote(picker, results, isEmptyByFilters(picker, results, rows) ? EMPTY_LOCK_TEXTS[lock] : null);
  retriggerPaging(results);
}

function syncLock(modal: Element, toolbar: Element, { onLockChange }: ModalFiltersHost, resync: () => void): void {
  if (!isPartnerStep(modal)) return removeLockControl(toolbar);
  syncLockControl(toolbar, filtersOf(modal).lock, (lock) => {
    changeFilters(modal, { lock });
    resync();
    onLockChange?.(toolbar, lock);
  });
}

function syncSearch(modal: Element, toolbar: Element, { listSearch }: ModalFiltersHost, resync: () => void): void {
  if (!isUserCardsStep(modal) || !canFilterLists(toolbar.ownerDocument)) return removeSearchControl(toolbar);
  const update = (patch: Partial<ModalFilters>) => {
    changeFilters(modal, patch);
    resync();
  };
  const { query, isSearchOpen, hasSearchFailed } = filtersOf(modal);
  const searchHost = {
    change: (nextQuery: string) => update({ query: nextQuery, hasSearchFailed: false }),
    toggle: (isOpen: boolean) => update({ isSearchOpen: isOpen }),
    retry: () => update({ hasSearchFailed: false }),
    enter: () => listSearch.enter(toolbar),
    leave: () => listSearch.leave(toolbar),
  };
  syncSearchControl(toolbar, { query, isOpen: isSearchOpen, hasFailed: hasSearchFailed }, searchHost);
  listSearch.search(toolbar, hasSearchFailed ? '' : query);
}

export function syncModalFilters(pageDocument: Document, host: ModalFiltersHost): void {
  const resync = () => syncModalFilters(pageDocument, host);
  for (const modal of pageDocument.querySelectorAll(MODAL)) {
    const toolbar = modal.querySelector(TOOLBAR);
    const picker = modal.querySelector<HTMLElement>(PICKER);
    if (toolbar) {
      syncLock(modal, toolbar, host, resync);
      syncSearch(modal, toolbar, host, resync);
    }
    if (picker) syncRows(modal, picker, filtersOf(modal));
  }
}

function changeWindow(toolbar: Element, patch: Partial<ModalFilters>, host: ModalFiltersHost): void {
  const modal = toolbar.closest(MODAL);
  if (!modal) return;
  changeFilters(modal, patch);
  syncModalFilters(toolbar.ownerDocument, host);
}

export const isFilterMutation = createMutationFilter(MODAL, OWN_NODES);

export function createModalFiltersWatcher({ nextFrame, ...host }: ModalFiltersWatcherHost) {
  const sync = () => syncModalFilters(document, host);
  const applyLock = (toolbar: Element, lock: LockView) => changeWindow(toolbar, { lock }, host);
  const failSearch = (toolbar: Element) => changeWindow(toolbar, { hasSearchFailed: true }, host);
  return { ...createFrameWatcher(isFilterMutation, sync, nextFrame), sync, applyLock, failSearch };
}
