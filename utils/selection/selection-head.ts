import { element, SITE_ICON_BUTTON } from '../shared/dom';
import { closeIcon, posterIcon } from '../shared/svg';
import { F_UNIT, formatAmount, hasR, R_RANK, UNKNOWN_MARK, type SideValue } from '../shared/trade-value';

const ICON_SIZE_PX = 20;
const AMOUNT_SEPARATOR = ' · ';

const TEXT = {
  poster: 'Постер',
  clear: 'Очистить выделение',
} as const;

export interface SelectionSummary {
  count: number;
  value: SideValue;
  clear: () => void;
  openPoster: (() => void) | null;
}

export interface SelectionHead {
  summary: HTMLElement;
  title: HTMLElement;
  value: HTMLElement;
  poster: HTMLButtonElement;
  clear: HTMLButtonElement;
}

const countTextOf = ({ count }: SelectionSummary): string => `Выбрано: ${count}`;

const amountOf = (amount: number, unit: string, isComplete: boolean): string => `${formatAmount(amount)}${unit}${isComplete ? '' : UNKNOWN_MARK}`;

function valueTextOf({ value }: SelectionSummary): string {
  const inF = amountOf(value.f, F_UNIT, value.complete);
  return hasR(value) ? [inF, amountOf(value.r.value, R_RANK, value.r.complete)].join(AMOUNT_SEPARATOR) : inF;
}

export function setText(target: Element, text: string): void {
  if (target.textContent !== text) target.textContent = text;
}

function createIconButton(label: string, icon: SVGSVGElement): HTMLButtonElement {
  const button = element('button', SITE_ICON_BUTTON);
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  icon.setAttribute('aria-hidden', 'true');
  button.append(icon);
  return button;
}

export function createSelectionHead(): SelectionHead {
  const summary = element('div', 'senkutools-selection-summary');
  const title = element('h4', 'caption caption-size-sm');
  title.setAttribute('role', 'status');
  const value = element('div', 'senkutools-selection-summary__value');
  summary.append(title, value);
  const poster = createIconButton(TEXT.poster, posterIcon(ICON_SIZE_PX));
  const clear = createIconButton(TEXT.clear, closeIcon(ICON_SIZE_PX));
  return { summary, title, value, poster, clear };
}

export function showSelectionHead({ title, value, poster, clear }: SelectionHead, view: SelectionSummary): void {
  setText(title, countTextOf(view));
  setText(value, valueTextOf(view));
  poster.hidden = view.openPoster === null;
  poster.onclick = view.openPoster;
  clear.onclick = view.clear;
}
