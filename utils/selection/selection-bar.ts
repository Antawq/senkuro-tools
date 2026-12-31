import { childWithClass, element } from '../shared/dom';
import { chevronIcon } from '../shared/svg';
import { createSelectionHead, showSelectionHead, type SelectionHead, type SelectionSummary } from './selection-head';

const BAR = 'senkutools-selection';

const TEXT = {
  toggle: 'Только выбранные',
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
}

export interface SelectionBar {
  sync: (grid: Element, view: BarView) => void;
  remove: () => void;
}

function createBar(): BarParts {
  const root = element('div', BAR);
  const head = createSelectionHead('span');
  const toggle = element('button', `${BAR}__toggle`);
  toggle.type = 'button';
  toggle.title = TEXT.toggle;
  const chevron = chevronIcon();
  chevron.setAttribute('aria-hidden', 'true');
  toggle.append(head.summary, chevron);
  root.append(toggle, head.actions, head.found);
  return { root, head, toggle };
}

export function createSelectionBar(): SelectionBar {
  let parts: BarParts | null = null;
  return {
    sync(grid, view) {
      parts ??= createBar();
      const { root, head, toggle } = parts;
      if (grid.nextElementSibling !== root) grid.after(root);
      toggle.setAttribute('aria-pressed', String(view.isOnlySelected));
      toggle.onclick = view.toggleView;
      toggle.disabled = view.count === 0;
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
