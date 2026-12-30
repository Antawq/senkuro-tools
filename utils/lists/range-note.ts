import { element, writeAttribute } from '../shared/dom';
import { PRICE_EMPTY_CLASS } from '../shared/price-filter-nodes';

export const EMPTY_LIST_TEXT = {
  search: 'Персонаж не найден',
  range: 'Нет карт в этом диапазоне цен',
} as const;

const EMPTY_ATTRIBUTE = 'data-senkutools-price-empty';

export function syncEmptyNote(listArea: Element | null, text: string | null): void {
  if (!listArea) return;
  writeAttribute(listArea, EMPTY_ATTRIBUTE, text === null ? null : '');
  const note = listArea.querySelector(`:scope > .${PRICE_EMPTY_CLASS}`);
  if (text === null) note?.remove();
  else if (!note) listArea.append(element('div', PRICE_EMPTY_CLASS, text));
  else if (note.textContent !== text) note.textContent = text;
}
