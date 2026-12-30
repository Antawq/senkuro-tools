const READY_EVENT = 'DOMContentLoaded';

export const whenDocumentReady = (pageDocument: Document): Promise<void> =>
  pageDocument.readyState === 'loading'
    ? new Promise((resolve) => pageDocument.addEventListener(READY_EVENT, () => resolve(), { once: true }))
    : Promise.resolve();
