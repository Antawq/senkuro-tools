import { vi } from 'vitest';

import type { SelectionHost } from '../../utils/selection/selection';

export const createSelectionHost = (over: Partial<SelectionHost> = {}): SelectionHost => ({
  schedule: vi.fn<() => void>(),
  findPosterAction: () => null,
  readFoundKeys: () => null,
  runAfter: (run, delayMs) => void setTimeout(run, delayMs),
  wait: () => Promise.resolve(null),
  ...over,
});
