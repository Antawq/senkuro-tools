import { isSelectedRow, SELECTED_ROW } from '../shared/card-rows';

const SITE_LONG_PRESS_MS = 300;
const SITE_RELEASE_MS = 10;
const MARGIN_MS = 20;
const HAND_EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointerleave'] as const;
const PICKED_ATTRIBUTE = 'data-senkutools-picked';

export interface RowPress {
  toggle: (rows: readonly Element[]) => void;
  isStarting: () => boolean;
}

const click = (row: Element): void => void row.dispatchEvent(new MouseEvent('click', { bubbles: false, cancelable: true }));

const point = (row: Element, name: 'pointerdown' | 'pointerup'): void => void row.dispatchEvent(new PointerEvent(name, { bubbles: true }));

export function createRowPress(pageDocument: Document, runAfter: (run: () => void, delayMs: number) => void): RowPress {
  const picked = new Set<Element>();
  let first: Element | null = null;
  let heldUntil = 0;

  const ignoreHand = (event: Event): void => {
    if (event.isTrusted && Date.now() < heldUntil) event.stopImmediatePropagation();
  };

  const pick = (row: Element): void => {
    if (!picked.delete(row)) picked.add(row);
    row.toggleAttribute(PICKED_ATTRIBUTE, picked.has(row));
  };

  const finish = (started: Element): void => {
    const isFirstWanted = picked.delete(started);
    const rest = [...picked];
    picked.clear();
    first = null;
    for (const row of [started, ...rest]) row.removeAttribute(PICKED_ATTRIBUTE);
    if (!isSelectedRow(started)) return;
    rest.forEach(click);
    if (!isFirstWanted) click(started);
  };

  const start = (row: Element): void => {
    first = row;
    heldUntil = Date.now() + SITE_LONG_PRESS_MS + MARGIN_MS;
    for (const name of HAND_EVENTS) pageDocument.addEventListener(name, ignoreHand, true);
    point(row, 'pointerdown');
    runAfter(() => {
      for (const name of HAND_EVENTS) pageDocument.removeEventListener(name, ignoreHand, true);
      point(row, 'pointerup');
      runAfter(() => finish(row), SITE_RELEASE_MS + MARGIN_MS);
    }, SITE_LONG_PRESS_MS + MARGIN_MS);
  };

  return {
    toggle(rows) {
      if (!first && pageDocument.querySelector(SELECTED_ROW)) return rows.forEach(click);
      rows.forEach(pick);
      const [row] = rows;
      if (!first && row) start(row);
    },
    isStarting: () => first !== null,
  };
}
