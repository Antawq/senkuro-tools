import { element } from '../shared/dom';
import { formatMoment } from '../shared/moments';
import { refreshIcon } from '../shared/svg';
import { R_RANK, UNKNOWN_LEGEND, UNKNOWN_MARK } from '../shared/trade-value';
import type { ProfileValueSummary } from './profile-cards';

const R_HIGHLIGHT = 'senkuro-rank-r';
const GUTTER_PROPERTY = '--senkuro-gutter';
const SHIFT_PROPERTY = '--senkuro-popover-shift';
const EMPTY = '-';
const ICON_SIZE_PX = 13;

const TEXT = {
  recount: 'Посчитать заново',
  value: 'Ценность: ',
  total: 'Всего: ',
  cards: ' карт',
  shards: ' осколков',
  separator: ' · ',
  countedAt: 'Посчитано ',
  bankRow: 'Банк:',
  cardsRow: 'Карты:',
} as const;

const isUnknown = (rankCount: string): boolean => rankCount.endsWith(UNKNOWN_MARK);

const isR = (rankCount: string): boolean => rankCount.endsWith(R_RANK) || rankCount.endsWith(`${R_RANK}${UNKNOWN_MARK}`);

function rankNode(rankCount: string): HTMLElement | string {
  if (!isR(rankCount) && !isUnknown(rankCount)) return rankCount;
  const span = element('span', isR(rankCount) ? R_HIGHLIGHT : undefined, rankCount);
  if (isUnknown(rankCount)) span.title = UNKNOWN_LEGEND;
  return span;
}

const rFirst = (rankCounts: string[]): string[] => [...rankCounts.filter(isR), ...rankCounts.filter((rankCount) => !isR(rankCount))];

function rankList(rankCounts: string[]): HTMLElement {
  const cell = element('span', 'senkuro-row-val');
  if (rankCounts.length === 0) cell.append(EMPTY);
  rankCounts.forEach((rankCount, index) => cell.append(...(index > 0 ? [' '] : []), rankNode(rankCount)));
  return cell;
}

function row(label: string, rankCounts: string[]): HTMLElement {
  const line = element('div', 'senkuro-popover-row');
  line.append(element('span', 'senkuro-row-label', label), rankList(rFirst(rankCounts)));
  return line;
}

function createHeader(valueText: string, recount: () => void): HTMLElement {
  const title = element('div', 'senkuro-popover-title');
  const caption = element('span', undefined, TEXT.value);
  caption.append(element('strong', 'senkuro-f-accent', valueText));
  title.append(caption);
  const button = element('button', 'senkuro-popover-refresh');
  button.type = 'button';
  button.title = TEXT.recount;
  button.append(refreshIcon(ICON_SIZE_PX));
  button.addEventListener('click', recount);
  const header = element('div', 'senkuro-popover-header');
  header.append(title, button);
  return header;
}

function createTotals({ totalCards, totalShards }: ProfileValueSummary): HTMLElement {
  const totals = element('div', undefined, TEXT.total);
  totals.append(element('strong', undefined, String(totalCards)), TEXT.cards);
  if (totalShards > 0) totals.append(TEXT.separator, element('strong', undefined, String(totalShards)), TEXT.shards);
  return totals;
}

export const countedAtText = (at: number): string => `${TEXT.countedAt}${formatMoment(new Date(at))}`;

export function createPopover(summary: ProfileValueSummary, at: number, recount: () => void): HTMLElement {
  const facts = element('div', 'senkuro-popover-meta');
  facts.append(createTotals(summary), element('div', undefined, countedAtText(at)));
  const body = element('div', 'senkuro-popover-body');
  body.append(row(TEXT.bankRow, [...summary.bank, ...summary.shardBank]), row(TEXT.cardsRow, [...summary.cards, ...summary.shards]));
  const popover = element('div', 'senkuro-profile-f-popover');
  popover.append(createHeader(summary.formattedF, recount), facts, body);
  return popover;
}

export function keepInView(popover: HTMLElement): void {
  popover.style.removeProperty(SHIFT_PROPERTY);
  const gutter = Number.parseFloat(getComputedStyle(popover).getPropertyValue(GUTTER_PROPERTY)) || 0;
  const { left, right } = popover.getBoundingClientRect();
  const shift = Math.min(right - (document.documentElement.clientWidth - gutter), left - gutter);
  if (shift > 0) popover.style.setProperty(SHIFT_PROPERTY, `${-shift}px`);
}
