import { element, writeAttribute } from './dom';
import { SEARCH_CLASS } from './modal-filter-nodes';
import { typedTermAt, type TermKind, type TypedTerm } from './search-terms';
import { createSuggestionList, type Suggestion } from './suggestion-list';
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
  example: '+ Мэттью, + Кагуя, - Акаги',
  clear: 'Очистить',
  close: 'Закрыть поиск',
  retry: 'Повторить',
  nothing: 'Нет в этом списке',
} as const;

export interface TermSuggestion extends Suggestion {
  term: string;
  isPart?: boolean;
}

export interface TypedText {
  text: string;
  isLeftOut: boolean;
  contextKind: TermKind;
  rest: string;
}

export type SuggestTerms = (toolbar: Element, typed: TypedText) => readonly TermSuggestion[] | null;

export interface SearchFieldView {
  query: string;
  hasFailed: boolean;
}

export interface SearchFieldHost {
  change: (query: string) => void;
  retry: () => void;
  enter: () => void;
  leave: () => void;
  suggest: (typed: TypedText) => readonly TermSuggestion[] | null;
}

export interface SearchField {
  box: HTMLElement;
  input: HTMLInputElement;
  retry: HTMLButtonElement;
  clear: HTMLButtonElement;
  refreshSuggestions: () => void;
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
  let isOffering = false;

  const stopOffering = (): void => {
    isOffering = false;
    suggestions.close();
  };
  const readTyped = () => typedTermAt(input.value, input.selectionStart ?? input.value.length);
  const suggestFor = (query: string, { isLeftOut, contextKind, start, end }: TypedTerm) =>
    host.suggest({ text: query.slice(start, end), isLeftOut, contextKind, rest: query.slice(0, start) + query.slice(end) });
  const refreshSuggestions = (): void => {
    const typed = isOffering ? readTyped() : undefined;
    const offered = typed ? suggestFor(input.value, typed) : null;
    if (offered?.length === 0) suggestions.showNote(SEARCH_TEXT.nothing);
    else suggestions.show(offered ?? []);
  };
  const choose = ({ term, isPart = false }: TermSuggestion): void => {
    const typed = readTyped();
    if (!typed) return;
    const before = input.value.slice(0, typed.start);
    const chosen = `${before}${before === '' ? '' : ' '}${term}${isPart ? ' ' : ''}`;
    const after = input.value.slice(typed.end);
    input.value = after === '' || /^[,;]/.test(after) ? `${chosen}${after}` : `${chosen} ${after}`;
    input.setSelectionRange(chosen.length, chosen.length);
    isOffering = isPart;
    host.change(input.value);
    refreshSuggestions();
  };
  const suggestions = createSuggestionList<TermSuggestion>(input, choose);
  input.addEventListener('input', () => {
    isOffering = true;
    host.change(input.value);
    refreshSuggestions();
  });
  input.addEventListener('keydown', (event) => {
    if (!suggestions.isOpen()) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') suggestions.step(event.key === 'ArrowDown' ? 1 : -1);
    else if (event.key === 'Escape') stopOffering();
    else if (event.key !== 'Enter') return;
    else if (!suggestions.pickActive()) stopOffering();
    event.preventDefault();
    event.stopPropagation();
  });
  input.addEventListener('focus', () => {
    input.placeholder = SEARCH_TEXT.example;
    isOffering = input.value === '';
    host.enter();
    refreshSuggestions();
  });
  input.addEventListener('blur', () => {
    input.placeholder = SEARCH_TEXT.placeholder;
    stopOffering();
    host.leave();
  });
  retry.addEventListener('click', () => host.retry());
  clear.addEventListener('click', () => {
    host.change('');
    input.focus();
  });
  box.append(leading, input, retry, clear, suggestions.root);
  return { box, input, retry, clear, refreshSuggestions };
}

export function showSearchField({ input, retry, clear, refreshSuggestions }: SearchField, { query, hasFailed }: SearchFieldView): void {
  if (input.value !== query) input.value = query;
  writeAttribute(input, 'aria-invalid', hasFailed ? 'true' : null);
  retry.hidden = !hasFailed;
  clear.hidden = query === '';
  refreshSuggestions();
}
