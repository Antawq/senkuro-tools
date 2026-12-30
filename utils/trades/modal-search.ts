import { element } from '../shared/dom';
import { SEARCH_CLASS } from '../shared/modal-filter-nodes';
import {
  createIconButton,
  createSearchField,
  SEARCH_TEXT,
  showSearchField,
  type SearchField,
  type SearchFieldHost,
  type SearchFieldView,
} from '../shared/search-field';
import { searchIcon } from '../shared/svg';
import { createToolbarControls } from '../shared/toolbar-controls';
import { MODAL_REFRESH_CLASS } from './modal-refresh';

const TRIGGER_CLASS = `${SEARCH_CLASS}__trigger`;
const CLOSE_CLASS = `${SEARCH_CLASS}__close`;
const OPEN_CLASS = `${SEARCH_CLASS}--open`;
const SITE_ICON_BUTTON = 'button button--secondary button--icon button-size--md';
const ICON_SIZE_PX = 20;
const SMALL_ICON_SIZE_PX = 16;
const LATER_CONTROLS = [`.${MODAL_REFRESH_CLASS}`];

export interface ModalSearchView extends SearchFieldView {
  isOpen: boolean;
}

export interface ModalSearchHost extends SearchFieldHost {
  toggle: (isOpen: boolean) => void;
}

interface SearchControl {
  wrapper: HTMLElement;
  trigger: HTMLButtonElement;
  field: SearchField;
}

const controls = createToolbarControls<SearchControl>();

function showView({ wrapper, trigger, field }: SearchControl, view: ModalSearchView): void {
  wrapper.classList.toggle(OPEN_CLASS, view.isOpen);
  trigger.hidden = view.isOpen;
  field.box.hidden = !view.isOpen;
  showSearchField(field, view);
}

function handleKeydown({ trigger, field }: SearchControl, host: ModalSearchHost, event: KeyboardEvent): void {
  if (event.key !== 'Escape' || field.box.hidden) return;
  event.preventDefault();
  event.stopPropagation();
  if (field.input.value !== '') return host.change('');
  host.toggle(false);
  trigger.focus();
}

function createControl(host: ModalSearchHost): SearchControl {
  const wrapper = element('div', SEARCH_CLASS);
  const trigger = createIconButton(`${SITE_ICON_BUTTON} ${TRIGGER_CLASS}`, SEARCH_TEXT.open, searchIcon(ICON_SIZE_PX));
  const close = createIconButton(CLOSE_CLASS, SEARCH_TEXT.close, searchIcon(SMALL_ICON_SIZE_PX));
  const field = createSearchField(close, host);
  const control: SearchControl = { wrapper, trigger, field };
  trigger.addEventListener('click', () => {
    host.toggle(true);
    field.input.focus();
  });
  close.addEventListener('click', () => {
    host.change('');
    host.toggle(false);
    trigger.focus();
  });
  wrapper.addEventListener('keydown', (event) => handleKeydown(control, host, event));
  wrapper.append(trigger, field.box);
  return control;
}

export function syncSearchControl(toolbar: Element, view: ModalSearchView, host: ModalSearchHost): void {
  showView(
    controls.place(toolbar, () => createControl(host), LATER_CONTROLS),
    view
  );
}

export const removeSearchControl = (toolbar: Element): void => controls.remove(toolbar);
