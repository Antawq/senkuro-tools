import { element } from '../shared/dom';
import { canFilterLists } from '../shared/list-filters';
import { SEARCH_CLASS } from '../shared/modal-filter-nodes';
import { createSearchField, showSearchField, type ListSearch, type SearchField, type SearchFieldHost } from '../shared/search-field';
import { searchIcon } from '../shared/svg';
import { createToolbarControls } from '../shared/toolbar-controls';
import { DECK_RESULTS, DECK_TOOLBAR, USER_CARD_FILTERS } from '../shared/user-card-filters';
import { extractProfileSlug } from './profile-cards';

export { SEARCH_CLASS };

const ICON_CLASS = `${SEARCH_CLASS}__close`;
const OPEN_CLASS = `${SEARCH_CLASS}--open`;
const POSTER_CONTROL = '.senkutools-poster__control';
const ICON_SIZE_PX = 16;
export const CARDS_PATH = /^\/users\/[^/?#]+\/cards\/?$/;

interface InventorySearchControl {
  wrapper: HTMLElement;
  field: SearchField;
}

interface SearchPlace {
  keyOf: (pageDocument: Document) => string | null;
  toolbar: string;
  laterControls: readonly string[];
}

interface SearchState {
  key: string | null;
  query: string;
  hasFailed: boolean;
  toolbar: Element | null;
}

const controls = createToolbarControls<InventorySearchControl>();

export const findCardsSlug = (pathname: string): string | null => (CARDS_PATH.test(pathname) ? extractProfileSlug(pathname) : null);

const pathnameOf = (pageDocument: Document): string => pageDocument.defaultView?.location.pathname ?? pageDocument.location?.pathname ?? '';

const SEARCH_PLACES: readonly SearchPlace[] = [
  { keyOf: (pageDocument) => findCardsSlug(pathnameOf(pageDocument)), toolbar: USER_CARD_FILTERS, laterControls: [POSTER_CONTROL] },
  { keyOf: (pageDocument) => (pageDocument.querySelector(DECK_RESULTS) ? pathnameOf(pageDocument) : null), toolbar: DECK_TOOLBAR, laterControls: [] },
];

const createState = (): SearchState => ({ key: null, query: '', hasFailed: false, toolbar: null });

const searchStates = new Map<SearchPlace, SearchState>(SEARCH_PLACES.map((place) => [place, createState()]));

export function resetInventorySearchState(): void {
  for (const state of searchStates.values()) Object.assign(state, createState());
}

function createControl(host: SearchFieldHost): InventorySearchControl {
  const wrapper = element('div', `${SEARCH_CLASS} ${OPEN_CLASS}`);
  const icon = element('span', ICON_CLASS);
  icon.setAttribute('aria-hidden', 'true');
  icon.append(searchIcon(ICON_SIZE_PX));
  const field = createSearchField(icon, host);
  wrapper.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || field.input.value === '') return;
    event.preventDefault();
    event.stopPropagation();
    host.change('');
    field.input.focus();
  });
  wrapper.append(field.box);
  return { wrapper, field };
}

function removeControl(state: SearchState): void {
  if (state.toolbar) controls.remove(state.toolbar);
  Object.assign(state, createState());
}

function show(state: SearchState, field: SearchField, toolbar: Element, { search }: ListSearch): void {
  showSearchField(field, state);
  search(toolbar, state.hasFailed ? '' : state.query);
}

function syncPlace(place: SearchPlace, state: SearchState, pageDocument: Document, listSearch: ListSearch): void {
  const key = place.keyOf(pageDocument);
  const toolbar = pageDocument.querySelector(place.toolbar);
  if (!key || !toolbar || !canFilterLists(pageDocument)) return removeControl(state);
  if (state.key !== key) removeControl(state);
  state.key = key;
  state.toolbar = toolbar;
  const ask = (patch: Partial<SearchState>) => {
    Object.assign(state, patch, { hasFailed: false });
    show(state, control.field, toolbar, listSearch);
  };
  const host: SearchFieldHost = {
    change: (query) => ask({ query }),
    retry: () => ask({}),
    enter: () => listSearch.enter(toolbar),
    leave: () => listSearch.leave(toolbar),
  };
  const control = controls.place(toolbar, () => createControl(host), place.laterControls);
  for (const duplicate of toolbar.querySelectorAll<HTMLElement>(`:scope > .${SEARCH_CLASS}`)) {
    if (duplicate !== control.wrapper) duplicate.remove();
  }
  show(state, control.field, toolbar, listSearch);
}

export function syncInventorySearch(pageDocument: Document, listSearch: ListSearch): void {
  for (const [place, state] of searchStates) syncPlace(place, state, pageDocument, listSearch);
}

export function failInventorySearch(toolbar: Element): void {
  const state = [...searchStates.values()].find((candidate) => candidate.toolbar === toolbar);
  const field = controls.find(toolbar)?.field;
  if (!state || !field) return;
  state.hasFailed = true;
  showSearchField(field, state);
}

export function isInventorySearchMissing(pageDocument: Document): boolean {
  if (!canFilterLists(pageDocument)) return false;
  return SEARCH_PLACES.some((place) => {
    const toolbar = pageDocument.querySelector(place.toolbar);
    return Boolean(place.keyOf(pageDocument) && toolbar && toolbar.querySelector(`:scope > .${SEARCH_CLASS}`) === null);
  });
}
