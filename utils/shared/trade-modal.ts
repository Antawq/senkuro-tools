import { TRADE_WINDOW, TRADE_WINDOW_TOOLBAR } from './site-places';

export const MODAL = TRADE_WINDOW;
export const HEADER = '.modal-trade__header';
export const TOOLBAR = TRADE_WINDOW_TOOLBAR;
export const PICKER = '.modal-trade__body';
export const RESULTS_CLASS = 'modal-trade__body-result';
export const CATALOG_STEP = 'из общего каталога';
export const PARTNER_STEP = 'Выбор карточек';

const headerTextOf = (modal: Element): string => String(modal.querySelector(HEADER)?.textContent);

export const isCatalogStep = (modal: Element): boolean => headerTextOf(modal).includes(CATALOG_STEP);

export const isUserCardsStep = (modal: Element): boolean => modal.querySelector(`.${RESULTS_CLASS}`) !== null && !isCatalogStep(modal);

export const isPartnerStep = (modal: Element): boolean => isUserCardsStep(modal) && headerTextOf(modal).includes(PARTNER_STEP);

export type ModalMode = 'trade' | 'upgrade' | 'split' | 'merge';

const MODE_HINTS: readonly (readonly [string, ModalMode])[] = [
  ['для переплавки', 'upgrade'],
  ['для раскола', 'split'],
  ['для объединения', 'merge'],
  ['Выбери до', 'trade'],
];

export function modalModeOf(modal: Element): ModalMode | null {
  const header = headerTextOf(modal);
  if (header.includes(CATALOG_STEP)) return null;
  return MODE_HINTS.find(([hint]) => header.includes(hint))?.[1] ?? null;
}
