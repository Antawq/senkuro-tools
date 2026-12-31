import { isAppMounted } from '../shared/app-mounted';
import { CARD_ROW, isSelectedRow, readCardRow, SELECTED_ROW } from '../shared/card-rows';
import { writeAttribute } from '../shared/dom';
import type { FrameWait } from '../shared/frame-wait';
import type { PageInputs } from '../shared/page-loop';
import { PRICE_EMPTY_CLASS } from '../shared/price-filter-nodes';
import { keptRowsSignal, SELECTION_CHANGED_EVENT, selectionKeyOf, wantedRowsSignal } from '../shared/selection-signal';
import { CARD_GRID, SIDE_COLUMN } from '../shared/site-places';
import { valueSide, type CardRef } from '../shared/trade-value';
import { findLockAction } from './card-lock';
import { createRowPress, type RowPress } from './row-press';
import { createSelectAll, type SelectAll } from './select-all';
import type { SelectionSummary } from './selection-head';
import { createSelectionBar, syncSelectionNote, type SelectionBar } from './selection-bar';
import { createSelectionWindow, type SelectedRow, type SelectionWindow } from './selection-window';

const KEPT_ATTRIBUTE = 'data-senkutools-kept';
const VIEW_ATTRIBUTE = 'data-senkutools-selection';
const ONLY_SELECTED = 'only';
const WIDE_PAGE = '(min-width: 992px)';

export interface SelectionHost {
  schedule: () => void;
  findPosterAction: () => (() => void) | null;
  readFoundKeys: () => readonly string[] | null;
  runAfter: (run: () => void, delayMs: number) => void;
  wait: FrameWait;
}

export interface Selection {
  sync: (inputs: PageInputs) => void;
  readCards: () => CardRef[];
  isPicking: () => boolean;
  setPicking: (isPicking: boolean) => void;
  leave: () => void;
  handleKeptRows: (event: Event) => void;
  handleClick: (event: Event) => void;
  dispose: () => void;
}

interface SelectionState {
  pageDocument: Document;
  host: SelectionHost;
  inputs: PageInputs | null;
  order: string[];
  keptCount: number;
  isOnlySelected: boolean;
  isPicking: boolean;
  anchor: Element | null;
  rowPress: RowPress;
  selectAll: SelectAll;
  watchedGrid: Element | null;
  watch: MutationObserver;
  widePage: MediaQueryList | null;
  bar: SelectionBar;
  selectionWindow: SelectionWindow;
}

const isKept = (row: Element): boolean => row.hasAttribute(KEPT_ATTRIBUTE);

const cardRowsOf = ({ pageDocument }: SelectionState): HTMLElement[] => [...pageDocument.querySelectorAll<HTMLElement>(CARD_ROW)];

const keyOf = (row: Element): string => {
  const { slug, shard } = readCardRow(row);
  return selectionKeyOf(slug, shard);
};

function watchGrid(state: SelectionState, grid: Element | null): void {
  if (state.watchedGrid === grid) return;
  state.watch.disconnect();
  state.watchedGrid = grid;
  if (grid) state.watch.observe(grid, { subtree: true, attributeFilter: ['class'] });
}

function markKept(state: SelectionState, rows: HTMLElement[]): void {
  const firstKept = rows.length - state.keptCount;
  rows.forEach((row, index) => writeAttribute(row, KEPT_ATTRIBUTE, index >= firstKept ? '' : null));
}

function returnUnselected(state: SelectionState, rows: HTMLElement[]): void {
  if (!rows.some((row) => isKept(row) && !isSelectedRow(row))) return;
  state.keptCount = 0;
  state.pageDocument.dispatchEvent(new CustomEvent(SELECTION_CHANGED_EVENT));
}

function inOrder(state: SelectionState): SelectedRow[] {
  const rowByKey = new Map([...state.pageDocument.querySelectorAll<HTMLElement>(SELECTED_ROW)].map((row) => [keyOf(row), row]));
  state.order = [...new Set([...state.order.filter((key) => rowByKey.has(key)), ...rowByKey.keys()])];
  return state.order.flatMap((key) => {
    const row = rowByKey.get(key);
    return row ? [{ key, row }] : [];
  });
}

const readCards = (state: SelectionState): CardRef[] => inOrder(state).map(({ row }) => readCardRow(row));

const findRow = (state: SelectionState, key: string): HTMLElement | undefined => inOrder(state).find((selected) => selected.key === key)?.row;

function clearSelection(state: SelectionState): void {
  state.isPicking = false;
  state.selectAll.forget();
  state.rowPress.toggle(inOrder(state).map(({ row }) => row));
  state.host.schedule();
}

const askForRows = (pageDocument: Document, keys: string[]): void =>
  void pageDocument.dispatchEvent(new CustomEvent(wantedRowsSignal.name, { detail: wantedRowsSignal.encode({ keys }) }));

function removeCard(state: SelectionState, key: string): void {
  const row = findRow(state, key);
  if (row) state.rowPress.toggle([row]);
}

function toggleView(state: SelectionState): void {
  state.isOnlySelected = !state.isOnlySelected;
  if (state.inputs) syncSelection(state, state.inputs);
}

function closeSelection(state: SelectionState, grid: Element | null): void {
  state.isOnlySelected = false;
  if (grid) writeAttribute(grid, VIEW_ATTRIBUTE, null);
  syncSelectionNote(grid, false);
  state.bar.remove();
  state.selectionWindow.remove();
}

function openSelection(state: SelectionState, grid: Element, selected: SelectedRow[], { database, settings }: PageInputs): void {
  const rows = selected.map(({ row }) => row);
  const isAny = selected.length > 0;
  const summary: SelectionSummary = {
    count: selected.length,
    value: valueSide({ cards: rows.map(readCardRow), hidden: 0 }, database, settings),
    clear: () => clearSelection(state),
    selectAll: state.selectAll.findAction(state.order),
    openPoster: isAny ? state.host.findPosterAction() : null,
    lock: findLockAction(state.pageDocument, rows, state.host.wait),
  };
  const column = state.widePage?.matches ? state.pageDocument.querySelector(SIDE_COLUMN) : null;
  if (column) {
    state.isOnlySelected = false;
    state.bar.remove();
    state.selectionWindow.sync(column, { ...summary, rows: selected, remove: (key) => removeCard(state, key) });
  } else {
    state.selectionWindow.remove();
    state.bar.sync(grid, { ...summary, isOnlySelected: state.isOnlySelected, toggleView: () => toggleView(state) });
  }
  writeAttribute(grid, VIEW_ATTRIBUTE, state.isOnlySelected ? ONLY_SELECTED : null);
}

function syncSelection(state: SelectionState, inputs: PageInputs): void {
  state.inputs = inputs;
  const grid = state.pageDocument.querySelector<HTMLElement>(CARD_GRID);
  watchGrid(state, grid);
  const rows = cardRowsOf(state);
  const selected = inOrder(state);
  markKept(state, rows);
  if (state.selectAll.isWaiting()) state.selectAll.sync();
  else if (!state.rowPress.isStarting()) returnUnselected(state, rows);
  if (selected.length === 0) state.isOnlySelected = false;
  if (!grid || !(state.isPicking || selected.length > 0) || !isAppMounted(state.pageDocument)) return closeSelection(state, grid);
  openSelection(state, grid, selected, inputs);
  const isExplained = state.pageDocument.querySelector(`.${PRICE_EMPTY_CLASS}`) !== null;
  syncSelectionNote(grid, !state.isOnlySelected && !isExplained && rows.every(isKept));
}

function selectRange(state: SelectionState, target: Element, anchor: Element): void {
  const rows = cardRowsOf(state).filter((row) => row === target || row === anchor || !isKept(row));
  const [first = 0, last = 0] = [rows.indexOf(anchor as HTMLElement), rows.indexOf(target as HTMLElement)].sort((left, right) => left - right);
  state.rowPress.toggle(rows.slice(first, last + 1).filter((row) => !isSelectedRow(row)));
}

function handleCardClick(state: SelectionState, event: Event): void {
  if (!event.isTrusted || !(event instanceof MouseEvent) || !(event.target instanceof Element)) return;
  const row = event.target.closest(CARD_ROW);
  if (!row) return;
  const { anchor } = state;
  state.anchor = row;
  const isSelecting = state.pageDocument.querySelector(SELECTED_ROW) !== null && !state.rowPress.isStarting();
  const isRange = isSelecting && event.shiftKey && anchor?.isConnected === true;
  if (!isRange && (isSelecting || !(state.isPicking || state.rowPress.isStarting()))) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (isRange) selectRange(state, row, anchor);
  else state.rowPress.toggle([row]);
}

export function createSelection(pageDocument: Document, host: SelectionHost): Selection {
  const rowPress = createRowPress(pageDocument, host.runAfter);
  const state: SelectionState = {
    pageDocument,
    host,
    inputs: null,
    order: [],
    keptCount: 0,
    isOnlySelected: false,
    isPicking: false,
    anchor: null,
    rowPress,
    selectAll: createSelectAll({
      readFoundKeys: () => host.readFoundKeys(),
      readShownKeys: () => cardRowsOf(state).flatMap((row) => (isKept(row) ? [] : [keyOf(row)])),
      readRowByKey: () => new Map(cardRowsOf(state).map((row) => [keyOf(row), row])),
      askForRows: (keys) => askForRows(pageDocument, keys),
      toggle: rowPress.toggle,
    }),
    watchedGrid: null,
    watch: new MutationObserver(host.schedule),
    widePage: pageDocument.defaultView?.matchMedia(WIDE_PAGE) ?? null,
    bar: createSelectionBar(),
    selectionWindow: createSelectionWindow(),
  };
  state.widePage?.addEventListener('change', host.schedule);
  return {
    sync: (inputs) => syncSelection(state, inputs),
    readCards: () => readCards(state),
    isPicking: () => state.isPicking,
    setPicking: (isPicking) => {
      state.isPicking = isPicking;
      host.schedule();
    },
    leave: () => {
      state.isPicking = false;
      state.selectAll.forget();
    },
    handleKeptRows: (event) => {
      state.keptCount = keptRowsSignal.read(event)?.count ?? state.keptCount;
    },
    handleClick: (event) => handleCardClick(state, event),
    dispose: () => {
      state.watch.disconnect();
      state.widePage?.removeEventListener('change', host.schedule);
    },
  };
}
