import { childWithClass, element } from '../shared/dom';
import { createSelectionHead, setText, showSelectionHead, type SelectionHead, type SelectionSummary } from './selection-head';

const BAR = 'senkutools-selection';
const SITE_TEXT_BUTTON = 'button button--secondary button--auto button-size--md';

const TEXT = {
  showSelected: 'Показать',
  showAll: 'Все карты',
  empty: 'Нет карточек',
} as const;

export interface BarView extends SelectionSummary {
  isOnlySelected: boolean;
  toggleView: () => void;
}

interface BarParts {
  root: HTMLElement;
  head: SelectionHead;
  toggle: HTMLButtonElement;
  toggleText: HTMLElement;
}

export interface SelectionBar {
  sync: (grid: Element, view: BarView) => void;
  remove: () => void;
}

function createBar(): BarParts {
  const root = element('div', BAR);
  const head = createSelectionHead();
  const toggle = element('button', SITE_TEXT_BUTTON);
  toggle.type = 'button';
  const toggleText = element('span');
  toggle.append(toggleText);
  root.append(head.summary, toggle, head.poster, head.clear);
  return { root, head, toggle, toggleText };
}

export function createSelectionBar(): SelectionBar {
  let parts: BarParts | null = null;
  return {
    sync(grid, view) {
      parts ??= createBar();
      const { root, head, toggle, toggleText } = parts;
      if (grid.nextElementSibling !== root) grid.after(root);
      setText(toggleText, view.isOnlySelected ? TEXT.showAll : TEXT.showSelected);
      toggle.onclick = view.toggleView;
      showSelectionHead(head, view);
    },
    remove() {
      parts?.root.remove();
      parts = null;
    },
  };
}

const NOTE = `${BAR}-note`;

export function syncSelectionNote(grid: Element | null, isEmpty: boolean): void {
  const area = grid?.parentElement;
  if (!grid || !area) return;
  const note = childWithClass(area, NOTE);
  if (!isEmpty) note?.remove();
  else if (!note) grid.after(element('div', NOTE, TEXT.empty));
}
