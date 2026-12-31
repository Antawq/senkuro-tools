import { PERCENT } from '../shared/cards';
import { writeAttribute } from '../shared/dom';
import { isQualified } from '../shared/search-terms';
import { canFilterLists, type ListChange, type PriceRange } from '../shared/list-filters';
import type { ListScope } from '../shared/list-scope';
import { listRowsSignal, listStateSignal, type ListOrder, type ListRows, type RowFacts, type ViewSort } from '../shared/list-signal';
import { retriggerPaging } from '../shared/paging-sentinel';
import { emptyTextOf, syncEmptyNote } from './empty-note';
import { listOrders, rowAt, type ListOrders, type RowShelf } from './list-order';
import { findClickedPlace, findMenuPlace, findPlaces, type ClickedPlace, type SortPlace } from './list-places';
import { RANGE_TEXT, rangeLabelOf, removeRangeControl, syncRangeControl } from './range-control';
import { createRowFilter, priceOf, type ListSource } from './row-filter';
import { DIRECTION_ASCENDING, MENU, MENU_ITEM, MODE_ATTRIBUTE, OWN_ITEM, PRICE_MODE, SEARCH_STATE_ATTRIBUTE } from './sort-dom';
import { cardsOf, clearOrder, markState, orderCards } from './sort-grid';
import { decorateMenu, isPriceMode, reflectLabel } from './sort-menu';
import { changeFilters, clearFilters, filtersKeyOf, isFiltered, isSearchEntered, readFilters } from './toolbar-filters';

const STALL_MS = 15000;
const ROWS_SHOWN_WHILE_READING = 60;

type Phase = 'idle' | 'reading' | 'whole' | 'partial';

interface SentOrder {
  viewId: number;
  question: string;
  orders: ListOrders;
  found?: RowFacts[];
}

export interface ListHost {
  setView: (isOn: boolean, sort: ViewSort) => void;
  sendOrder: (order: ListOrder) => void;
  runAfter: (run: () => void, delayMs: number) => void;
  schedule: () => void;
  rememberRange?: (toolbar: Element, range: PriceRange | null) => void;
  filtersFailed?: (toolbar: Element) => void;
}

export interface ReadRows {
  rows: readonly RowFacts[];
  isWhole: boolean;
}

export interface ListController {
  sync: (source: ListSource) => void;
  sortByPrice: (toolbar: Element) => void;
  change: (toolbar: Element, change: ListChange) => void;
  readFound: () => readonly RowFacts[] | null;
  readRows: (toolbar: Element) => ReadRows | null;
  handleClick: (event: Event) => void;
  handleState: (event: Event) => void;
  handleRows: (event: Event) => void;
}

interface ControllerState {
  pageDocument: Document;
  scope: ListScope;
  host: ListHost;
  phase: Phase;
  place: SortPlace | null;
  sort: ViewSort;
  percent: number | null;
  eventCount: number;
  viewId: number | null;
  shelf: RowShelf;
  revision: number;
  source: ListSource | null;
  lookedAt: string | null;
  sent: SentOrder | null;
  orderedResults: HTMLElement | null;
  servedResults: WeakSet<Element>;
}

const EMPTY_SHELF: RowShelf = { head: [], tail: [] };

const percentOf = (loaded: number, total: number | null): number | null => (total ? Math.min(PERCENT, Math.floor((loaded * PERCENT) / total)) : null);

const isWaitingForPacks = (toolbar: Element, { packs }: ListSource): boolean => packs === null && isQualified(readFilters(toolbar).search ?? '', 'pack');

const isWanted = (toolbar: Element): boolean => isPriceMode(toolbar) || isFiltered(toolbar);

const isActive = (toolbar: Element): boolean => isWanted(toolbar) || isSearchEntered(toolbar);

const sortOf = (toolbar: Element): ViewSort => (isPriceMode(toolbar) ? 'price' : 'site');

const questionOf = (toolbar: Element, { commission }: ListSource): string => JSON.stringify([sortOf(toolbar), filtersKeyOf(readFilters(toolbar)), commission]);

const isViewRunning = ({ phase }: ControllerState): boolean => phase === 'reading' || phase === 'whole';

const isAnswered = ({ sent, viewId, source }: ControllerState, toolbar: Element): boolean =>
  sent !== null && source !== null && sent.viewId === viewId && sent.question === questionOf(toolbar, source);

function watchStall(state: ControllerState, seenEventCount: number): void {
  state.host.runAfter(() => {
    if (state.phase !== 'reading') return;
    if (state.eventCount !== seenEventCount) return watchStall(state, state.eventCount);
    fallBack(state);
  }, STALL_MS);
}

function forgetRows(state: ControllerState): void {
  state.viewId = null;
  state.shelf = EMPTY_SHELF;
  state.lookedAt = null;
}

function fallBack(state: ControllerState): void {
  if (!isViewRunning(state)) return;
  const { place } = state;
  if (place) {
    clearFilters(place.toolbar);
    state.host.filtersFailed?.(place.toolbar);
  }
  if (place && (!place.canOrderLoadedCards || !isPriceMode(place.toolbar))) return endMode(state, place.toolbar);
  state.phase = 'partial';
  state.sent = null;
  forgetRows(state);
  state.host.setView(false, state.sort);
  state.host.schedule();
}

function beginView(state: ControllerState, place: SortPlace, sort: ViewSort): void {
  state.phase = 'reading';
  state.place = place;
  state.sort = sort;
  state.percent = null;
  state.sent = null;
  forgetRows(state);
  const seenEventCount = state.eventCount;
  state.host.setView(true, sort);
  watchStall(state, seenEventCount);
}

function switchSort(state: ControllerState, sort: ViewSort): void {
  if (!isViewRunning(state) || state.sort === sort) return;
  state.sort = sort;
  state.host.setView(true, sort);
}

function endView(state: ControllerState): void {
  if (state.phase === 'idle') return;
  state.phase = 'idle';
  state.place = null;
  state.sent = null;
  forgetRows(state);
  state.host.setView(false, state.sort);
}

function endMode(state: ControllerState, toolbar: Element): void {
  toolbar.removeAttribute(MODE_ATTRIBUTE);
  clearFilters(toolbar);
  endView(state);
  state.host.schedule();
}

const firstRows = ({ descending, ascending }: ListOrders): ListOrders => ({
  descending: descending.slice(0, ROWS_SHOWN_WHILE_READING),
  ascending: ascending.slice(0, ROWS_SHOWN_WHILE_READING),
});

const isSameOrder = (left: number[], right: number[]): boolean => left.length === right.length && left.every((index, place) => index === right[place]);

const isSameOrders = (left: ListOrders, right: ListOrders): boolean =>
  isSameOrder(left.descending, right.descending) && isSameOrder(left.ascending, right.ascending);

function ordersNow(state: ControllerState, toolbar: Element, source: ListSource): ListOrders | null {
  const isWhole = state.phase === 'whole';
  const sort = sortOf(toolbar);
  if (!isWhole && sort === 'price') return null;
  const orders = listOrders(state.shelf, sort, createRowFilter(readFilters(toolbar), source), (row) => priceOf(row, source));
  if (isWhole) return orders;
  const orderedNow = firstRows(orders);
  const isNews = orders.descending.length > 0 && !(isAnswered(state, toolbar) && state.sent && isSameOrders(state.sent.orders, orderedNow));
  return isNews ? orderedNow : null;
}

function answerList(state: ControllerState, toolbar: Element, source: ListSource): void {
  const { viewId, shelf, phase } = state;
  if (viewId === null || !(isWanted(toolbar) || state.sent) || isWaitingForPacks(toolbar, source)) return;
  const question = questionOf(toolbar, source);
  const lookedAt = JSON.stringify([question, viewId, shelf.head.length, shelf.tail.length, phase, source.names !== null, source.packs?.length]);
  if (state.lookedAt === lookedAt) return;
  state.lookedAt = lookedAt;
  const orders = ordersNow(state, toolbar, source);
  if (!orders) return;
  const isContinued = state.sent?.question === question;
  state.revision += 1;
  state.sent = { viewId, question, orders };
  state.host.sendOrder({ viewId, revision: state.revision, isContinued, ...orders });
}

const markSearch = (toolbar: Element, isLoading: boolean): void => writeAttribute(toolbar, SEARCH_STATE_ATTRIBUTE, isLoading ? 'loading' : null);

function clearCardOrder(state: ControllerState): void {
  if (state.orderedResults) clearOrder(cardsOf(state.orderedResults));
  state.orderedResults = null;
}

function releasePlace({ toolbar, results }: SortPlace): void {
  toolbar.removeAttribute(MODE_ATTRIBUTE);
  clearFilters(toolbar);
  markSearch(toolbar, false);
  reflectLabel(toolbar, 'off');
  if (results) markState(results, null);
}

function showLoadedCards(state: ControllerState, results: HTMLElement, toolbar: Element, source: ListSource): void {
  state.orderedResults = results;
  markState(results, 'partial');
  reflectLabel(toolbar, 'partial');
  orderCards(cardsOf(results), source, toolbar.querySelector(DIRECTION_ASCENDING) === null);
}

function showPlace(state: ControllerState, { results, toolbar }: SortPlace, source: ListSource): void {
  const isReading = state.phase === 'reading';
  markSearch(toolbar, isReading && readFilters(toolbar).search !== null);
  if (results && state.phase === 'partial') return showLoadedCards(state, results, toolbar, source);
  clearCardOrder(state);
  if (results) markState(results, isReading && isWanted(toolbar) && !isAnswered(state, toolbar) ? 'loading' : null);
  if (!isPriceMode(toolbar)) reflectLabel(toolbar, 'off');
  else reflectLabel(toolbar, isReading ? 'loading' : 'price', state.percent);
}

function endPreviousPlace(state: ControllerState, toolbar: Element): void {
  if (state.place && state.place.toolbar !== toolbar) endMode(state, state.place.toolbar);
}

function startOrSwitch(state: ControllerState, place: SortPlace): void {
  const sort = sortOf(place.toolbar);
  if (isViewRunning(state)) switchSort(state, sort);
  else beginView(state, place, sort);
}

const findPlace = (state: ControllerState, toolbar: Element): SortPlace | undefined =>
  findPlaces(state.pageDocument, state.scope).find((place) => place.toolbar === toolbar && place.isCardList);

function enterPriceMode(state: ControllerState, place: SortPlace): void {
  endPreviousPlace(state, place.toolbar);
  place.toolbar.setAttribute(MODE_ATTRIBUTE, PRICE_MODE);
  startOrSwitch(state, place);
  state.host.schedule();
}

function choosePriceMode(state: ControllerState, { place, trigger }: ClickedPlace): void {
  enterPriceMode(state, place);
  trigger.click();
}

function sortByPrice(state: ControllerState, toolbar: Element): void {
  const place = findPlace(state, toolbar);
  if (place && !isPriceMode(toolbar)) enterPriceMode(state, place);
}

function leavePriceMode(state: ControllerState, toolbar: Element): void {
  toolbar.removeAttribute(MODE_ATTRIBUTE);
  if (isActive(toolbar)) switchSort(state, 'site');
  else endView(state);
  state.host.schedule();
}

function changeList(state: ControllerState, toolbar: Element, change: ListChange): void {
  const place = findPlace(state, toolbar);
  if (!place || !changeFilters(toolbar, change)) return;
  if (isActive(toolbar)) {
    endPreviousPlace(state, toolbar);
    startOrSwitch(state, place);
  } else if (state.place?.toolbar === toolbar) endView(state);
  state.host.schedule();
}

function decorateOpenMenu(state: ControllerState): void {
  const menuPlace = findMenuPlace(state.pageDocument);
  if (menuPlace?.scope === state.scope && menuPlace.isCardList) decorateMenu(state.pageDocument, isPriceMode(menuPlace.toolbar));
}

const isActivePlace = (state: ControllerState, { toolbar }: SortPlace): boolean => state.place?.toolbar === toolbar;

const rangeLabelFor = (state: ControllerState, place: SortPlace, range: PriceRange | null): string =>
  state.phase === 'reading' && isActivePlace(state, place) && range !== null ? rangeLabelOf(state.percent) : RANGE_TEXT.trigger;

function emptyTextFor(state: ControllerState, place: SortPlace): string | null {
  if (state.phase !== 'whole' || !isActivePlace(state, place) || !isAnswered(state, place.toolbar)) return null;
  return state.sent?.orders.descending.length === 0 ? emptyTextOf(readFilters(place.toolbar)) : null;
}

function syncListArea(state: ControllerState, place: SortPlace, canFilter: boolean): void {
  const { toolbar, listArea, isCardList, mobileClass } = place;
  syncEmptyNote(listArea, emptyTextFor(state, place));
  if (!canFilter || !isCardList) return removeRangeControl(toolbar);
  const { range } = readFilters(toolbar);
  syncRangeControl(toolbar, mobileClass, { label: rangeLabelFor(state, place, range), range }, (_toolbar, nextRange) => {
    changeList(state, toolbar, { range: nextRange });
    state.host.rememberRange?.(toolbar, nextRange);
  });
}

function syncActivePlace(state: ControllerState, source: ListSource, places: SortPlace[]): void {
  const place = places.find((candidate) => candidate.isCardList && isActive(candidate.toolbar));
  for (const other of places) if (other !== place) releasePlace(other);
  if (!place) {
    clearCardOrder(state);
    return endView(state);
  }
  if (state.phase === 'idle') beginView(state, place, sortOf(place.toolbar));
  else switchSort(state, sortOf(place.toolbar));
  state.place = place;
  if (isViewRunning(state)) answerList(state, place.toolbar, source);
  showPlace(state, place, source);
}

function retriggerServedPaging(state: ControllerState, places: SortPlace[]): void {
  const served = state.sent ? state.place?.results : null;
  if (served) state.servedResults.add(served);
  for (const { results } of places) if (results && state.servedResults.has(results)) retriggerPaging(results);
}

function syncLists(state: ControllerState, source: ListSource): void {
  state.source = source;
  const places = findPlaces(state.pageDocument, state.scope);
  const canFilter = canFilterLists(state.pageDocument);
  decorateOpenMenu(state);
  syncActivePlace(state, source, places);
  for (const place of places) syncListArea(state, place, canFilter);
  retriggerServedPaging(state, places);
}

function findClickedItem(state: ControllerState, event: Event): { menuItem: Element; clicked: ClickedPlace } | null {
  const menuItem = event.target instanceof Element ? event.target.closest(`${MENU} ${MENU_ITEM}`) : null;
  const clicked = menuItem ? findClickedPlace(state.pageDocument) : null;
  return menuItem && clicked?.place.scope === state.scope && clicked.place.isCardList ? { menuItem, clicked } : null;
}

function handleSortClick(state: ControllerState, event: Event): void {
  const clickedItem = findClickedItem(state, event);
  if (!clickedItem) return;
  const { menuItem, clicked } = clickedItem;
  if (menuItem.matches(OWN_ITEM)) {
    if (event.target instanceof HTMLInputElement) choosePriceMode(state, clicked);
  } else if (isPriceMode(clicked.place.toolbar)) leavePriceMode(state, clicked.place.toolbar);
}

const isListening = (state: ControllerState, scope: ListScope): boolean => scope === state.scope && isViewRunning(state);

function startReading(state: ControllerState): void {
  forgetRows(state);
  if (state.phase === 'reading') return;
  state.phase = 'reading';
  watchStall(state, state.eventCount);
}

function handleViewState(state: ControllerState, event: Event): void {
  const viewState = listStateSignal.read(event);
  if (!viewState || !isListening(state, viewState.scope)) return;
  state.eventCount += 1;
  if (viewState.name !== 'loading') return fallBack(state);
  if (viewState.loaded === 0) startReading(state);
  state.percent = percentOf(viewState.loaded, viewState.total);
  state.host.schedule();
}

function shelve(state: ControllerState, { viewId, head, tail }: ListRows): void {
  const isKnown = state.viewId === viewId;
  const { shelf } = state;
  state.shelf = isKnown ? { head: shelf.head.concat(head), tail: shelf.tail.concat(tail) } : { head, tail };
  if (!isKnown) state.revision = 0;
  state.viewId = viewId;
}

function handleViewRows(state: ControllerState, event: Event): void {
  const rows = listRowsSignal.read(event);
  if (!rows || !isListening(state, rows.scope) || rows.viewId < (state.viewId ?? 0)) return;
  state.eventCount += 1;
  shelve(state, rows);
  state.phase = rows.isWhole ? 'whole' : 'reading';
  if (state.place && state.source) answerList(state, state.place.toolbar, state.source);
  state.host.schedule();
}

function readRows({ place, shelf, viewId, phase }: ControllerState, toolbar: Element): ReadRows | null {
  if (place?.toolbar !== toolbar || viewId === null) return null;
  shelf.rows ??= [...shelf.head, ...shelf.tail];
  return { rows: shelf.rows, isWhole: phase === 'whole' };
}

function readFound({ phase, place, sent, shelf }: ControllerState): readonly RowFacts[] | null {
  if (phase !== 'whole' || !sent || !place || !isFiltered(place.toolbar)) return null;
  sent.found ??= sent.orders.descending.flatMap((index) => rowAt(shelf, index) ?? []);
  return sent.found;
}

export function createListController(pageDocument: Document, scope: ListScope, host: ListHost): ListController {
  const state: ControllerState = {
    pageDocument,
    scope,
    host,
    phase: 'idle',
    place: null,
    sort: 'price',
    percent: null,
    eventCount: 0,
    viewId: null,
    shelf: EMPTY_SHELF,
    revision: 0,
    source: null,
    lookedAt: null,
    sent: null,
    orderedResults: null,
    servedResults: new WeakSet(),
  };
  return {
    sync: (source) => syncLists(state, source),
    sortByPrice: (toolbar) => sortByPrice(state, toolbar),
    change: (toolbar, change) => changeList(state, toolbar, change),
    readFound: () => readFound(state),
    readRows: (toolbar) => readRows(state, toolbar),
    handleClick: (event) => handleSortClick(state, event),
    handleState: (event) => handleViewState(state, event),
    handleRows: (event) => handleViewRows(state, event),
  };
}
