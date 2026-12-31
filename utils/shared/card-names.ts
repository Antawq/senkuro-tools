import { browser } from 'wxt/browser';

import { NAMES_FILE } from './assets';
import { createNameBook, type NameBook } from './card-tables';

export async function loadNames(): Promise<NameBook> {
  const response = await fetch(browser.runtime.getURL(`/${NAMES_FILE}`));
  if (!response.ok) throw new Error(`${NAMES_FILE}: HTTP ${response.status}`);
  return createNameBook((await response.json()) as Record<string, Record<string, string>>);
}
