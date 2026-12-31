import { element, SITE_ICON_BUTTON, SITE_WIDE_BUTTON } from '../shared/dom';
import { closeIcon, lockIcon, openLockIcon, posterIcon } from '../shared/svg';
import { amountOf, F_UNIT, hasR, R_RANK, type SideValue } from '../shared/trade-value';
import { LOCK_TEXT, type LockAction } from './card-lock';
import type { FoundAction } from './found-select';

const ICON_SIZE_PX = 20;
const AMOUNT_SEPARATOR = ' · ';

const TEXT = {
  poster: 'Постер',
  howToPick: 'Нажимайте на карты',
  clear: 'Очистить выделение',
} as const;

export interface SelectionSummary {
  count: number;
  value: SideValue;
  clear: () => void;
  selectFound: FoundAction | null;
  openPoster: (() => void) | null;
  lock: LockAction | null;
}

export interface SelectionHead {
  summary: HTMLElement;
  title: HTMLElement;
  value: HTMLElement;
  actions: HTMLElement;
  found: HTMLButtonElement;
  poster: HTMLButtonElement;
  lock: HTMLButtonElement;
  unlock: HTMLButtonElement;
  clear: HTMLButtonElement;
}

const foundTextOf = ({ count }: FoundAction): string => `Выделить найденные: ${count}`;

const countTextOf = ({ count }: SelectionSummary): string => `Выбрано: ${count}`;

function valueTextOf({ count, value }: SelectionSummary): string {
  if (count === 0) return TEXT.howToPick;
  const inF = amountOf(value.f, F_UNIT, value.complete);
  return hasR(value) ? [inF, amountOf(value.r.value, R_RANK, value.r.complete)].join(AMOUNT_SEPARATOR) : inF;
}

function setText(target: Element, text: string): void {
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

export function createSelectionHead(titleTag: 'h4' | 'span'): SelectionHead {
  const summary = element('span', 'senkutools-selection-summary');
  const title = element(titleTag, 'caption caption-size-sm');
  title.setAttribute('aria-live', 'polite');
  const value = element('span', 'senkutools-selection-summary__value');
  summary.append(title, value);
  const poster = createIconButton(TEXT.poster, posterIcon(ICON_SIZE_PX));
  const lock = createIconButton(LOCK_TEXT.lock, lockIcon(ICON_SIZE_PX));
  const unlock = createIconButton(LOCK_TEXT.unlock, openLockIcon(ICON_SIZE_PX));
  const clear = createIconButton(TEXT.clear, closeIcon(ICON_SIZE_PX));
  const actions = element('div', 'senkutools-selection-actions');
  actions.append(poster, lock, unlock, clear);
  const found = element('button', `${SITE_WIDE_BUTTON} senkutools-selection-found`);
  found.type = 'button';
  return { summary, title, value, actions, found, poster, lock, unlock, clear };
}

function showAction(button: HTMLButtonElement, press: (() => void) | null): void {
  button.hidden = press === null;
  button.onclick = press;
}

export function showSelectionHead({ title, value, found, poster, lock, unlock, clear }: SelectionHead, view: SelectionSummary): void {
  setText(title, countTextOf(view));
  setText(value, valueTextOf(view));
  if (view.selectFound) setText(found, foundTextOf(view.selectFound));
  showAction(found, view.selectFound?.press ?? null);
  showAction(poster, view.openPoster);
  showAction(lock, view.lock?.isLocking === true ? view.lock.press : null);
  showAction(unlock, view.lock?.isLocking === false ? view.lock.press : null);
  showAction(clear, view.clear);
}
