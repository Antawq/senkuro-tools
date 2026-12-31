import { CARD_LINK } from '../shared/cards';
import { SELECTED_CLASS } from '../shared/card-rows';
import { element } from '../shared/dom';
import { createSelectionHead, showSelectionHead, type SelectionHead, type SelectionSummary } from './selection-head';

const WINDOW = 'senkutools-selection-window';
const CARD = `${WINDOW}__card`;
const SITE_BLOCK = 'card card--other';
const SITE_SCROLL = 'scrollbar';
const BACK_FACE = '.card-collect-preview__back';
const REFERENCE = /url\(["']?#([^"')]+)["']?\)/g;
const REMOVE_LABEL = 'Убрать из выбранных';

export interface SelectedRow {
  key: string;
  row: HTMLElement;
}

export interface WindowView extends SelectionSummary {
  rows: readonly SelectedRow[];
  remove: (key: string) => void;
}

interface CardCopy {
  source: string;
  node: HTMLElement;
}

interface WindowParts {
  root: HTMLElement;
  head: SelectionHead;
  cards: HTMLElement;
}

export interface SelectionWindow {
  sync: (column: Element, view: WindowView) => void;
  remove: () => void;
}

function renameIds(copy: Element, suffix: string): void {
  const owned = [...copy.querySelectorAll('[id]')];
  if (owned.length === 0) return;
  for (const node of owned) node.id = `${node.id}${suffix}`;
  for (const node of copy.querySelectorAll('*')) {
    for (const { name, value: text } of [...node.attributes]) {
      if (text.includes('url(')) node.setAttribute(name, text.replace(REFERENCE, `url(#$1${suffix})`));
    }
  }
}

function copyCanvases(row: Element, copy: Element): void {
  const originals = row.querySelectorAll('canvas');
  copy.querySelectorAll('canvas').forEach((canvas, index) => {
    const original = originals[index];
    if (original && original.width > 0 && original.height > 0) canvas.getContext('2d')?.drawImage(original, 0, 0);
  });
}

function createCopy({ key, row }: SelectedRow): HTMLElement {
  const copy = row.cloneNode(true) as HTMLElement;
  copyCanvases(row, copy);
  copy.querySelector(BACK_FACE)?.remove();
  copy.classList.remove(SELECTED_CLASS);
  for (const { name } of [...copy.attributes]) if (name.startsWith('data-senkutools-') || name === 'data-index') copy.removeAttribute(name);
  renameIds(copy, `-${WINDOW}`);
  const name = copy.querySelector('img')?.alt;
  copy.querySelector(CARD_LINK)?.setAttribute('aria-label', [REMOVE_LABEL, name].filter(Boolean).join(': '));
  const card = element('div', CARD);
  card.dataset.senkutoolsKey = key;
  card.title = REMOVE_LABEL;
  card.append(copy);
  return card;
}

const sourceOf = (row: HTMLElement): string =>
  [...row.children]
    .map((child) => (child.matches('.card-collect-preview__status') ? child.innerHTML : (child.querySelector('img')?.currentSrc ?? '')))
    .join('\n');

function createWindow(): WindowParts {
  const root = element('article', `${SITE_BLOCK} ${WINDOW}`);
  const header = element('header', `${WINDOW}__header`);
  const head = createSelectionHead('h4');
  header.append(head.summary, head.actions);
  const cards = element('div', `${WINDOW}__cards ${SITE_SCROLL}`);
  root.append(header, head.found, cards);
  return { root, head, cards };
}

export function createSelectionWindow(): SelectionWindow {
  const copies = new Map<string, CardCopy>();
  let parts: WindowParts | null = null;
  let view: WindowView | null = null;

  const copyOf = (selected: SelectedRow): HTMLElement => {
    const source = sourceOf(selected.row);
    const known = copies.get(selected.key);
    if (known?.source === source) return known.node;
    const node = createCopy(selected);
    copies.set(selected.key, { source, node });
    return node;
  };

  const syncCards = (cards: HTMLElement, rows: readonly SelectedRow[]): void => {
    const nodes = rows.map(copyOf);
    const keys = new Set(rows.map(({ key }) => key));
    for (const key of [...copies.keys()]) if (!keys.has(key)) copies.delete(key);
    for (const card of [...cards.children]) if (!nodes.includes(card as HTMLElement)) card.remove();
    nodes.forEach((node, index) => {
      if (cards.children[index] !== node) cards.insertBefore(node, cards.children[index] ?? null);
    });
  };

  const handleClick = (event: Event): void => {
    const card = event.target instanceof Element ? event.target.closest<HTMLElement>(`.${CARD}`) : null;
    if (!card) return;
    event.preventDefault();
    view?.remove(card.dataset.senkutoolsKey ?? '');
  };

  const openWindow = (): WindowParts => {
    const created = createWindow();
    created.cards.addEventListener('click', handleClick);
    return created;
  };

  return {
    sync(column, nextView) {
      view = nextView;
      parts ??= openWindow();
      const { root, head, cards } = parts;
      if (column.firstElementChild !== root) column.prepend(root);
      showSelectionHead(head, nextView);
      syncCards(cards, nextView.rows);
    },
    remove() {
      parts?.root.remove();
      parts = null;
      copies.clear();
    },
  };
}
