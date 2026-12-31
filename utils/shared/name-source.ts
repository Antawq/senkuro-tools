import type { NameBook } from './card-tables';
import { createLateSource, type LateSource } from './late-source';

export interface NameSource extends LateSource<NameBook> {
  find: (slug: string) => string | null | undefined;
}

export function createNameSource(load: () => Promise<NameBook>, onLoaded: () => void): NameSource {
  const source = createLateSource<NameBook>(load, new Map(), onLoaded);
  return {
    ...source,
    find(slug) {
      const names = source.read();
      if (names) return names.get(slug)?.name ?? null;
      source.request();
      return undefined;
    },
  };
}
