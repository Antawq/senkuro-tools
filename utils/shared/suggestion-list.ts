import { element, writeAttribute } from './dom';

const LIST_CLASS = 'senkutools-suggestions';
const OPTION_CLASS = `${LIST_CLASS}__option`;

export interface Suggestion {
  name: string;
  note: string;
}

export interface SuggestionList<Offered extends Suggestion> {
  root: HTMLElement;
  show: (suggestions: readonly Offered[]) => void;
  showNote: (text: string) => void;
  close: () => void;
  isOpen: () => boolean;
  step: (offset: 1 | -1) => void;
  pickActive: () => boolean;
}

let listCount = 0;

const keyOf = (suggestions: readonly Suggestion[]): string => JSON.stringify(suggestions.map(({ name, note }) => [name, note]));

export function createSuggestionList<Offered extends Suggestion>(input: HTMLInputElement, pick: (suggestion: Offered) => void): SuggestionList<Offered> {
  const root = element('div', LIST_CLASS);
  root.id = `${LIST_CLASS}-${(listCount += 1)}`;
  root.setAttribute('role', 'listbox');
  root.hidden = true;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', root.id);
  let shown: readonly Offered[] = [];
  let shownKey = '';
  let active = -1;

  const setOpen = (isOpen: boolean): void => {
    root.hidden = !isOpen;
    input.setAttribute('aria-expanded', String(isOpen));
  };

  const setActive = (index: number): void => {
    active = index;
    [...root.children].forEach((option, place) => {
      option.setAttribute('aria-selected', String(place === index));
      if (place === index) option.scrollIntoView({ block: 'nearest' });
    });
    writeAttribute(input, 'aria-activedescendant', root.children[index]?.id ?? null);
  };

  const createOption = (suggestion: Offered, index: number): HTMLButtonElement => {
    const option = element('button', OPTION_CLASS);
    option.type = 'button';
    option.id = `${root.id}-${index}`;
    option.tabIndex = -1;
    option.setAttribute('role', 'option');
    option.append(element('span', `${LIST_CLASS}__name`, suggestion.name));
    if (suggestion.note) option.append(element('span', `${LIST_CLASS}__note`, suggestion.note));
    option.addEventListener('pointerdown', (event) => event.preventDefault());
    option.addEventListener('click', () => pick(suggestion));
    return option;
  };

  const close = (): void => {
    shown = [];
    shownKey = '';
    setActive(-1);
    setOpen(false);
  };

  return {
    root,
    show(suggestions) {
      if (suggestions.length === 0) return close();
      const key = keyOf(suggestions);
      if (key === shownKey) return;
      shown = suggestions;
      shownKey = key;
      root.replaceChildren(...suggestions.map(createOption));
      setActive(-1);
      setOpen(true);
    },
    showNote(text) {
      if (!root.hidden && shown.length === 0 && root.textContent === text) return;
      close();
      root.replaceChildren(element('p', `${LIST_CLASS}__message`, text));
      setOpen(true);
    },
    close,
    isOpen: () => !root.hidden,
    step(offset) {
      if (shown.length === 0) return;
      setActive(active === -1 && offset === -1 ? shown.length - 1 : (active + offset + shown.length) % shown.length);
    },
    pickActive() {
      const suggestion = shown[active];
      if (suggestion) pick(suggestion);
      return suggestion !== undefined;
    },
  };
}
