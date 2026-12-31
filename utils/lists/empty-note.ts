import { element, writeAttribute } from '../shared/dom';
import type { ListFilters } from '../shared/list-filters';
import { PRICE_EMPTY_CLASS } from '../shared/price-filter-nodes';
import { isQualified } from '../shared/search-terms';

export const EMPTY_LIST_TEXT = {
  search: 'Персонаж не найден',
  qualified: 'Карты не найдены',
  range: 'Нет карт в этом диапазоне цен',
  unlocked: 'Нет доступных карт (все заблокированы)',
  locked: 'Нет заблокированных карт',
  cards: 'Нет карт',
  shards: 'Нет осколков',
} as const;

const EMPTY_ATTRIBUTE = 'data-senkutools-price-empty';

export function emptyTextOf({ search, range, lock, shards }: ListFilters): string | null {
  if (search !== null) return EMPTY_LIST_TEXT[isQualified(search) ? 'qualified' : 'search'];
  if (range !== null) return EMPTY_LIST_TEXT.range;
  if (lock !== 'all') return EMPTY_LIST_TEXT[lock];
  return shards === 'all' ? null : EMPTY_LIST_TEXT[shards];
}

export function syncEmptyNote(listArea: Element | null, text: string | null): void {
  if (!listArea) return;
  writeAttribute(listArea, EMPTY_ATTRIBUTE, text === null ? null : '');
  const note = listArea.querySelector(`:scope > .${PRICE_EMPTY_CLASS}`);
  if (text === null) note?.remove();
  else if (!note) listArea.append(element('div', PRICE_EMPTY_CLASS, text));
  else if (note.textContent !== text) note.textContent = text;
}
