import { PERCENT } from '../shared/cards';
import type { Database } from '../shared/database';
import { writeAttribute } from '../shared/dom';
import { canFilterLists } from '../shared/list-filters';
import type { ListScope } from '../shared/list-scope';
import { retriggerPaging } from '../shared/paging-sentinel';
import { priceRowsSignal, priceStateSignal, type PriceOrder, type PriceRows, type ViewSort } from '../shared/price-signal';
import type { Settings } from '../shared/settings';
import { createNameFilter, isSearchEntered, readSearch, searchKeyOf, writeSearch, writeSearchEntered } from './name-search';
import { createPriceLookup, listOrders } from './price-order';
import { rangeKeyOf, readRange, writeRange, type PriceRange } from './price-range';
import { RANGE_TEXT, rangeLabelOf, removeRangeControl, syncRangeControl } from './range-control';
import { EMPTY_LIST_TEXT, syncEmptyNote } from './range-note';
import { DIRECTION_ASCENDING, MENU, MENU_ITEM, MODE_ATTRIBUTE, OWN_ITEM, PRICE_MODE, SEARCH_STATE_ATTRIBUTE, WATCHED_AREAS } from './sort-dom';
import { cardsOf, clearOrder, markState, orderCards } from './sort-grid';
import { decorateMenu, isPriceMode, reflectLabel } from './sort-menu';
import { findClickedPlace, findMenuPlace, findPlaces, type ClickedPlace, type SortPlace } from './sort-places';

const STALL_MS = 15000;

type Phase = 'idle' | 'loading' | 'ready' | 'partial';

interface PriceInputs {
  database: Database;
  commission: boolean;
}

interface SentOrder extends PriceInputs {
  sort: ViewSort;
  rangeKey: string | null;
  searchKey: string | null;
  shownCount: number;
}

export interface SortHost {
  setView: (isOn: boolean, sort: ViewSort) => void;
  sendOrder: (order: PriceOrder) => void;
  runAfter: (run: () => void, delayMs: number) => void;
  schedule: () => void;
  rememberRange?: (toolbar: Element, range: PriceRange | null) => void;
  searchFailed?: (toolbar: Element) => void;
}

export interface PriceSort {
  sync: (database: Database, settings: Pick<Settings, 'commission'>) => void;
  applyPriceSort: (toolbar: Element) => void;
  applyRange: (toolbar: Element, range: PriceRange | null) => void;
  applySearch: (toolbar: Element, query: string) => void;
  enterSearch: (toolbar: Element) => void;
  leaveSearch: (toolbar: Element) => void;
  handleClick: (event: Event) => void;
  handleState: (event: Event) => void;
  handleRows: (event: Event) => void;
}

const isInWatchedArea = (node: Node): boolean => node instanceof Element && (node.matches(WATCHED_AREAS) || node.querySelector(WATCHED_AREAS) !== null);

export function hasSortMutation(mutations: Iterable<MutationRecord>): boolean {
  for (const { target, addedNodes, removedNodes } of mutations) {
    const targetElement = target instanceof Element ? target : target.parentElement;
    if (targetElement?.closest(WATCHED_AREAS) || [...addedNodes, ...removedNodes].some(isInWatchedArea)) return true;
  }
  return false;
}

const percentOf = (loaded: number, total: number | null): number | null => (total ? Math.min(PERCENT, Math.floor((loaded * PERCENT) / total)) : null);

const isFiltered = (toolbar: Element): boolean => readRange(toolbar) !== null || readSearch(toolbar) !== null;

const isWanted = (toolbar: Element): boolean => isPriceMode(toolbar) || isFiltered(toolbar);

const isActive = (toolbar: Element): boolean => isWanted(toolbar) || isSearchEntered(toolbar);

function clearFilters(toolbar: Element): void {
  writeRange(toolbar, null);
  writeSearch(toolbar, null);
  writeSearchEntered(toolbar, false);
}

const sortOf = (toolbar: Element): ViewSort => (isPriceMode(toolbar) ? 'price' : 'site');

interface SortState {
  pageDocument: Document;
  scope: ListScope;
  host: SortHost;
  phase: Phase;
  place: SortPlace | null;
  sort: ViewSort;
  percent: number | null;
  eventCount: number;
  rows: PriceRows | null;
  revision: number;
  inputs: PriceInputs | null;
  sentWith: SentOrder | null;
  servedResults: WeakSet<Element>;
}

const isViewRunning = (state: SortState): boolean => state.phase === 'loading' || state.phase === 'ready';

function watchStall(state: SortState, seenEventCount: number): void {
  state.host.runAfter(() => {
    if (state.phase !== 'loading') return;
    if (state.eventCount !== seenEventCount) return watchStall(state, state.eventCount);
    fallBack(state);
  }, STALL_MS);
}

function fallBack(state: SortState): void {
  if (!isViewRunning(state)) return;
  const place = state.place;
  const wasSearching = place !== null && readSearch(place.toolbar) !== null;
  if (place) clearFilters(place.toolbar);
  if (wasSearching) state.host.searchFailed?.(place.toolbar);
  if (place && (!place.canOrderLoadedCards || !isPriceMode(place.toolbar))) return endMode(state, place.toolbar);
  state.phase = 'partial';
  state.rows = null;
  state.sentWith = null;
  state.host.setView(false, state.sort);
  state.host.schedule();
}

function beginView(state: SortState, place: SortPlace, sort: ViewSort): void {
  state.phase = 'loading';
  state.place = place;
  state.sort = sort;
  state.percent = null;
  state.rows = null;
  state.sentWith = null;
  state.host.setView(true, sort);
  watchStall(state, state.eventCount);
}

function switchSort(state: SortState, sort: ViewSort): void {
  if (!isViewRunning(state) || state.sort === sort) return;
  state.sort = sort;
  state.host.setView(true, sort);
}

function endView(state: SortState): void {
  if (state.phase === 'idle') return;
  state.phase = 'idle';
  state.place = null;
  state.rows = null;
  state.sentWith = null;
  state.host.setView(false, state.sort);
}

function endMode(state: SortState, toolbar: Element): void {
  toolbar.removeAttribute(MODE_ATTRIBUTE);
  clearFilters(toolbar);
  endView(state);
  state.host.schedule();
}

function sendOrder(state: SortState, current: PriceInputs): void {
  const rows = state.rows;
  if (!rows) return;
  const range = state.place ? readRange(state.place.toolbar) : null;
  const searchKey = state.place ? readSearch(state.place.toolbar) : null;
  const isNamed = createNameFilter(searchKey, current.database);
  state.revision += 1;
  const orders = listOrders(rows.slugs, createPriceLookup(current.database, current.commission), state.sort, range, (index) =>
    isNamed(rows.slugs[index] ?? null, rows.names[index] ?? null)
  );
  state.host.sendOrder({ viewId: rows.viewId, revision: state.revision, ...orders });
  state.sentWith = { ...current, sort: state.sort, rangeKey: rangeKeyOf(range), searchKey, shownCount: orders.descending.length };
}

const markSearch = (toolbar: Element, isLoading: boolean): void => writeAttribute(toolbar, SEARCH_STATE_ATTRIBUTE, isLoading ? 'loading' : null);

function releasePlace(place: SortPlace): void {
  place.toolbar.removeAttribute(MODE_ATTRIBUTE);
  clearFilters(place.toolbar);
  markSearch(place.toolbar, false);
  reflectLabel(place.toolbar, 'off');
  if (!place.results) return;
  markState(place.results, null);
  clearOrder(cardsOf(place.results));
}

function showLabel(state: SortState, toolbar: Element): void {
  if (!isPriceMode(toolbar)) reflectLabel(toolbar, 'off');
  else reflectLabel(toolbar, state.phase === 'loading' ? 'loading' : 'price', state.percent);
}

function showPlace(state: SortState, place: SortPlace, current: PriceInputs): void {
  const { results, toolbar } = place;
  markSearch(toolbar, state.phase === 'loading' && readSearch(toolbar) !== null);
  if (!results) return showLabel(state, toolbar);
  if (state.phase === 'partial') {
    markState(results, 'partial');
    reflectLabel(toolbar, 'partial');
    orderCards(cardsOf(results), current.database, current.commission, toolbar.querySelector(DIRECTION_ASCENDING) === null);
    return;
  }
  markState(results, state.phase === 'loading' && isWanted(toolbar) ? 'loading' : null);
  clearOrder(cardsOf(results));
  showLabel(state, toolbar);
}

function endPreviousPlace(state: SortState, place: SortPlace): void {
  if (state.place && state.place.toolbar !== place.toolbar) endMode(state, state.place.toolbar);
}

function startOrSwitch(state: SortState, place: SortPlace): void {
  const sort = sortOf(place.toolbar);
  if (state.phase === 'idle' || state.phase === 'partial') beginView(state, place, sort);
  else switchSort(state, sort);
}

function enterPriceMode(state: SortState, place: SortPlace): void {
  endPreviousPlace(state, place);
  place.toolbar.setAttribute(MODE_ATTRIBUTE, PRICE_MODE);
  startOrSwitch(state, place);
  state.host.schedule();
}

function choosePriceMode(state: SortState, { place, trigger }: ClickedPlace): void {
  enterPriceMode(state, place);
  trigger.click();
}

function applyPriceSort(state: SortState, toolbar: Element): void {
  const place = findPlaces(state.pageDocument, state.scope).find((candidate) => candidate.toolbar === toolbar);
  if (place?.isCardList && !isPriceMode(toolbar)) enterPriceMode(state, place);
}

function leavePriceMode(state: SortState, toolbar: Element): void {
  toolbar.removeAttribute(MODE_ATTRIBUTE);
  if (isFiltered(toolbar)) switchSort(state, 'site');
  else endView(state);
  state.host.schedule();
}

function applyFilter(state: SortState, toolbar: Element, isSame: boolean, write: () => void): void {
  if (isSame) return;
  const place = findPlaces(state.pageDocument, state.scope).find((candidate) => candidate.toolbar === toolbar);
  if (!place?.isCardList) return;
  endPreviousPlace(state, place);
  write();
  if (isActive(toolbar)) startOrSwitch(state, place);
  else endView(state);
  state.host.schedule();
}

const applyRange = (state: SortState, toolbar: Element, range: PriceRange | null): void =>
  applyFilter(state, toolbar, rangeKeyOf(readRange(toolbar)) === rangeKeyOf(range), () => writeRange(toolbar, range));

const applySearch = (state: SortState, toolbar: Element, query: string): void =>
  applyFilter(state, toolbar, readSearch(toolbar) === searchKeyOf(query), () => writeSearch(toolbar, searchKeyOf(query)));

const setSearchEntered = (state: SortState, toolbar: Element, isEntered: boolean): void =>
  applyFilter(state, toolbar, isSearchEntered(toolbar) === isEntered, () => writeSearchEntered(toolbar, isEntered));

const hasSentFilters = (sent: SentOrder, toolbar: Element): boolean =>
  sent.rangeKey === rangeKeyOf(readRange(toolbar)) && sent.searchKey === readSearch(toolbar);

const hasSentInputs = (sent: SentOrder, { database, commission }: PriceInputs): boolean => sent.database === database && sent.commission === commission;

function needsNewOrder(state: SortState, current: PriceInputs, { toolbar }: SortPlace): boolean {
  if (state.rows === null || !isViewRunning(state)) return false;
  const sent = state.sentWith;
  if (sent === null) return isWanted(toolbar);
  return sent.sort !== state.sort || !hasSentInputs(sent, current) || !hasSentFilters(sent, toolbar);
}

function decorateOpenMenu(state: SortState): void {
  const menuPlace = findMenuPlace(state.pageDocument);
  if (menuPlace?.scope === state.scope && menuPlace.isCardList) decorateMenu(state.pageDocument, isPriceMode(menuPlace.toolbar));
}

function rangeLabelFor(state: SortState, place: SortPlace): string {
  const isLoading = state.phase === 'loading' && state.place?.toolbar === place.toolbar && readRange(place.toolbar) !== null;
  return isLoading ? rangeLabelOf(state.percent) : RANGE_TEXT.trigger;
}

function emptyTextOf(state: SortState, { toolbar }: SortPlace): string | null {
  const sent = state.sentWith;
  if (state.phase !== 'ready' || state.place?.toolbar !== toolbar || sent?.shownCount !== 0) return null;
  if (!hasSentFilters(sent, toolbar)) return null;
  if (sent.searchKey !== null) return EMPTY_LIST_TEXT.search;
  return sent.rangeKey === null ? null : EMPTY_LIST_TEXT.range;
}

function syncRangeControls(state: SortState, places: SortPlace[]): void {
  const canFilter = canFilterLists(state.pageDocument);
  for (const place of places) {
    syncEmptyNote(place.listArea, emptyTextOf(state, place));
    if (!canFilter || !place.isCardList) removeRangeControl(place.toolbar);
    else
      syncRangeControl(place.toolbar, place.mobileClass, { label: rangeLabelFor(state, place), range: readRange(place.toolbar) }, (toolbar, range) => {
        applyRange(state, toolbar, range);
        state.host.rememberRange?.(toolbar, range);
      });
  }
}

function syncActivePlace(state: SortState, current: PriceInputs, places: SortPlace[]): void {
  const place = places.find((candidate) => candidate.isCardList && isActive(candidate.toolbar));
  for (const other of places) if (other !== place) releasePlace(other);
  if (!place) return endView(state);
  if (state.phase === 'idle') beginView(state, place, sortOf(place.toolbar));
  else switchSort(state, sortOf(place.toolbar));
  state.place = place;
  if (needsNewOrder(state, current, place)) sendOrder(state, current);
  showPlace(state, place, current);
}

function retriggerServedPaging(state: SortState, places: SortPlace[]): void {
  const served = state.phase === 'ready' ? state.place?.results : null;
  if (served) state.servedResults.add(served);
  for (const { results } of places) if (results && state.servedResults.has(results)) retriggerPaging(results);
}

function syncSort(state: SortState, current: PriceInputs): void {
  state.inputs = current;
  const places = findPlaces(state.pageDocument, state.scope);
  decorateOpenMenu(state);
  syncActivePlace(state, current, places);
  syncRangeControls(state, places);
  retriggerServedPaging(state, places);
}

function findClickedItem(state: SortState, event: Event): { menuItem: Element; clicked: ClickedPlace } | null {
  const menuItem = event.target instanceof Element ? event.target.closest(`${MENU} ${MENU_ITEM}`) : null;
  const clicked = menuItem ? findClickedPlace(state.pageDocument) : null;
  return menuItem && clicked?.place.scope === state.scope && clicked.place.isCardList ? { menuItem, clicked } : null;
}

function handleSortClick(state: SortState, event: Event): void {
  const clickedItem = findClickedItem(state, event);
  if (!clickedItem) return;
  const { menuItem, clicked } = clickedItem;
  if (menuItem.matches(OWN_ITEM)) {
    if (event.target instanceof HTMLInputElement) choosePriceMode(state, clicked);
  } else if (isPriceMode(clicked.place.toolbar)) leavePriceMode(state, clicked.place.toolbar);
}

const isListening = (state: SortState, scope: ListScope): boolean => scope === state.scope && isViewRunning(state);

function handleViewState(state: SortState, event: Event): void {
  const viewState = priceStateSignal.read(event);
  if (!viewState || !isListening(state, viewState.scope)) return;
  state.eventCount += 1;
  if (viewState.name === 'loading') {
    if (state.phase === 'ready') {
      state.rows = null;
      state.sentWith = null;
      watchStall(state, state.eventCount);
    }
    state.phase = 'loading';
    state.percent = percentOf(viewState.loaded, viewState.total);
  } else if (viewState.name === 'ready') state.phase = 'ready';
  else fallBack(state);
  state.host.schedule();
}

const isStale = ({ phase, rows }: SortState, { viewId }: PriceRows): boolean => phase === 'ready' && rows !== null && viewId <= rows.viewId;

function handleViewRows(state: SortState, event: Event): void {
  const scopedRows = priceRowsSignal.read(event);
  if (!scopedRows || !isListening(state, scopedRows.scope) || isStale(state, scopedRows)) return;
  state.eventCount += 1;
  state.rows = { viewId: scopedRows.viewId, slugs: scopedRows.slugs, names: scopedRows.names };
  state.revision = 0;
  state.sentWith = null;
  if (state.inputs && state.place && isWanted(state.place.toolbar)) sendOrder(state, state.inputs);
}

export function createPriceSort(pageDocument: Document, scope: ListScope, host: SortHost): PriceSort {
  const state: SortState = {
    pageDocument,
    scope,
    host,
    phase: 'idle',
    place: null,
    sort: 'price',
    percent: null,
    eventCount: 0,
    rows: null,
    revision: 0,
    inputs: null,
    sentWith: null,
    servedResults: new WeakSet(),
  };
  return {
    sync: (database, { commission }) => syncSort(state, { database, commission }),
    applyPriceSort: (toolbar) => applyPriceSort(state, toolbar),
    applyRange: (toolbar, range) => applyRange(state, toolbar, range),
    applySearch: (toolbar, query) => applySearch(state, toolbar, query),
    enterSearch: (toolbar) => setSearchEntered(state, toolbar, true),
    leaveSearch: (toolbar) => setSearchEntered(state, toolbar, false),
    handleClick: (event) => handleSortClick(state, event),
    handleState: (event) => handleViewState(state, event),
    handleRows: (event) => handleViewRows(state, event),
  };
}
