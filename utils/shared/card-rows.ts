import { CARD_LINK, CARD_ROW_CLASS, slugFromHref } from './cards';
import { CARD_GRID } from './site-places';
import type { CardRef } from './trade-value';

export const CARD_ROW = `${CARD_GRID} > .${CARD_ROW_CLASS}`;
export const SELECTED_CLASS = 'user-card--selected';
export const SELECTED_ROW = `${CARD_ROW}.${SELECTED_CLASS}`;

const SHARD_ROW_CLASS = `${CARD_ROW_CLASS}--shard`;
const STATUS = `.${CARD_ROW_CLASS}__status`;

export const isLockedRow = (row: Element): boolean => row.querySelector(`${STATUS} svg`) !== null;

export const isSelectedRow = (row: Element): boolean => row.classList.contains(SELECTED_CLASS);

export const readCardRow = (row: Element): CardRef => ({
  slug: slugFromHref(row.querySelector(CARD_LINK)?.getAttribute('href')),
  quantity: Number.parseInt(row.querySelector(STATUS)?.textContent ?? '', 10) || 1,
  shard: row.classList.contains(SHARD_ROW_CLASS),
});
