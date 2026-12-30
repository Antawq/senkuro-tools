import { describe, expect, it, vi } from 'vitest';

import { whenDocumentReady } from '../utils/shared/document-ready';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('whenDocumentReady', () => {
  it('waits for the page to be read in', async () => {
    const page = document.implementation.createHTMLDocument('page');
    Object.defineProperty(page, 'readyState', { value: 'loading' });
    const ready = vi.fn();
    void whenDocumentReady(page).then(ready);
    await settle();
    expect(ready).not.toHaveBeenCalled();
    page.dispatchEvent(new Event('DOMContentLoaded'));
    await settle();
    expect(ready).toHaveBeenCalledOnce();
  });

  it('does not wait when the page is read in already', async () => {
    const page = document.implementation.createHTMLDocument('page');
    Object.defineProperty(page, 'readyState', { value: 'interactive' });
    await expect(whenDocumentReady(page)).resolves.toBeUndefined();
  });
});
