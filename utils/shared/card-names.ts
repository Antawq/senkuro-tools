import { browser } from 'wxt/browser';

import { NAMES_FILE } from './assets';
import { createNameBook, type NameBook } from './card-tables';

async function request(): Promise<NameBook> {
  const response = await fetch(browser.runtime.getURL(`/${NAMES_FILE}`));
  if (!response.ok) throw new Error(`${NAMES_FILE}: HTTP ${response.status}`);
  return createNameBook((await response.json()) as Record<string, Record<string, string>>);
}

export const loadNames = (): Promise<NameBook> =>
  request().catch((error: unknown) => {
    console.error(`SenkuTools: ${NAMES_FILE}`, error);
    return createNameBook({});
  });
