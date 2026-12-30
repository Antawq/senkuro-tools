import { searchSignal } from '@/utils/search/search-event';
import { createSearchKeys } from '@/utils/search/search-keys';
import { createSearchSignals } from '@/utils/search/search-signal';
import { createSearchView } from '@/utils/search/search-view';
import type { PageHost } from './page-host';

export function installSiteSearch({ ctx }: PageHost): void {
  const signals = createSearchSignals();
  const searchHost = {
    runAfter: (run: () => void, delayMs: number) => void ctx.setTimeout(run, delayMs),
    isContextValid: () => !ctx.isInvalid,
    signals,
  };
  const keys = createSearchKeys(document, searchHost);
  const view = createSearchView(document, searchHost);
  ctx.addEventListener(document, searchSignal.name, signals.handleEvent);
  ctx.addEventListener(document, 'focusin', view.syncView, { capture: true });
  ctx.addEventListener(document, 'input', view.syncView, { capture: true });
  ctx.addEventListener(document, 'click', view.handleClick, { capture: true });
  ctx.addEventListener(document, 'keydown', keys.handleKeydown, { capture: true });
  ctx.addEventListener(document, 'input', keys.handleInput, { capture: true });
  ctx.onInvalidated(keys.dispose);
  ctx.onInvalidated(view.dispose);
}
