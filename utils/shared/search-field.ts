import { element, writeAttribute } from './dom';
import { SEARCH_CLASS } from './modal-filter-nodes';
import { closeIcon } from './svg';

const BOX_CLASS = `${SEARCH_CLASS}__box`;
const INPUT_CLASS = `${SEARCH_CLASS}__input`;
const RETRY_CLASS = `${SEARCH_CLASS}__retry`;
const CLEAR_CLASS = `${SEARCH_CLASS}__clear`;
const ICON_SIZE_PX = 16;

export const SEARCH_TEXT = {
  open: 'Поиск персонажа',
  field: 'Имя персонажа',
  placeholder: 'Имя персонажа...',
  clear: 'Очистить',
  close: 'Закрыть поиск',
  retry: 'Повторить',
} as const;

export interface ListSearch {
  search: (toolbar: Element, query: string) => void;
  enter: (toolbar: Element) => void;
  leave: (toolbar: Element) => void;
}

export interface SearchFieldView {
  query: string;
  hasFailed: boolean;
}

export interface SearchFieldHost {
  change: (query: string) => void;
  retry: () => void;
  enter: () => void;
  leave: () => void;
}

export interface SearchField {
  box: HTMLElement;
  input: HTMLInputElement;
  retry: HTMLButtonElement;
  clear: HTMLButtonElement;
}

export function createIconButton(className: string, label: string, icon: SVGSVGElement): HTMLButtonElement {
  const button = element('button', className);
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  icon.setAttribute('aria-hidden', 'true');
  button.append(icon);
  return button;
}

function createInput(): HTMLInputElement {
  const input = element('input', INPUT_CLASS);
  input.type = 'text';
  input.placeholder = SEARCH_TEXT.placeholder;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('aria-label', SEARCH_TEXT.field);
  return input;
}

export function createSearchField(leading: HTMLElement, host: SearchFieldHost): SearchField {
  const box = element('div', BOX_CLASS);
  const input = createInput();
  const retry = element('button', RETRY_CLASS, SEARCH_TEXT.retry);
  const clear = createIconButton(CLEAR_CLASS, SEARCH_TEXT.clear, closeIcon(ICON_SIZE_PX));
  retry.type = 'button';
  input.addEventListener('input', () => host.change(input.value));
  input.addEventListener('focus', () => host.enter());
  input.addEventListener('blur', () => host.leave());
  retry.addEventListener('click', () => host.retry());
  clear.addEventListener('click', () => {
    host.change('');
    input.focus();
  });
  box.append(leading, input, retry, clear);
  return { box, input, retry, clear };
}

export function showSearchField({ input, retry, clear }: SearchField, { query, hasFailed }: SearchFieldView): void {
  if (input.value !== query) input.value = query;
  writeAttribute(input, 'aria-invalid', hasFailed ? 'true' : null);
  retry.hidden = !hasFailed;
  clear.hidden = query === '';
}
