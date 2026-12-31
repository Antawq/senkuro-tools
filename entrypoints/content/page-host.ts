import type { ContentScriptContext } from '#imports';

export interface PageHost {
  ctx: ContentScriptContext;
  isTouch: boolean;
  nextFrame: (run: () => void) => void;
  schedule: () => void;
  requestNames: () => void;
}
