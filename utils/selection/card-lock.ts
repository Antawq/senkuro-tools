import { isLockedRow } from '../shared/card-rows';
import type { FrameWait } from '../shared/frame-wait';
import { OWN_CARDS_MENU_BUTTON, USER_CARD_FILTERS } from '../shared/site-places';

const MENU_ITEMS = '#user-actions button';
const QUIET_ATTRIBUTE = 'data-senkutools-quiet-menu';

export const LOCK_TEXT = {
  lock: 'Запретить обмен',
  unlock: 'Разрешить обмен',
} as const;

export interface LockAction {
  isLocking: boolean;
  press: () => void;
}

const findItem = (pageDocument: Document, label: string): HTMLElement | null =>
  [...pageDocument.querySelectorAll<HTMLElement>(MENU_ITEMS)].find((item) => item.textContent?.trim() === label) ?? null;

async function pressMenuItem(pageDocument: Document, trigger: HTMLElement, label: string, wait: FrameWait): Promise<void> {
  const root = pageDocument.documentElement;
  root.setAttribute(QUIET_ATTRIBUTE, '');
  try {
    if (!pageDocument.querySelector(MENU_ITEMS)) trigger.click();
    (await wait(() => findItem(pageDocument, label)))?.click();
  } finally {
    root.removeAttribute(QUIET_ATTRIBUTE);
  }
}

export function findLockAction(pageDocument: Document, selectedRows: readonly Element[], wait: FrameWait): LockAction | null {
  const trigger = pageDocument.querySelector<HTMLElement>(`${USER_CARD_FILTERS} ${OWN_CARDS_MENU_BUTTON}`);
  if (!trigger || selectedRows.length === 0) return null;
  const isLocking = !selectedRows.every(isLockedRow);
  return { isLocking, press: () => void pressMenuItem(pageDocument, trigger, isLocking ? LOCK_TEXT.lock : LOCK_TEXT.unlock, wait) };
}
