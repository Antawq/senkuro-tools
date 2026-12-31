import type { ContentScriptContext } from '#imports';
import type { PageInputs } from '@/utils/shared/page-loop';

export interface PageHost {
  ctx: ContentScriptContext;
  isTouch: boolean;
  nextFrame: (run: () => void) => void;
  schedule: () => void;
  readBooks: () => Pick<PageInputs, 'names' | 'packs'>;
  requestNames: () => void;
  requestPacks: () => void;
}
