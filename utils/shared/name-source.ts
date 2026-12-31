import type { NameBook } from './card-tables';

export interface NameSource {
  read: () => NameBook | null;
  request: () => void;
  find: (slug: string) => string | null | undefined;
}

export function createNameSource(load: () => Promise<NameBook>, onLoaded: () => void): NameSource {
  let names: NameBook | null = null;
  let isAsked = false;
  const request = (): void => {
    if (isAsked) return;
    isAsked = true;
    void load().then((loaded) => {
      names = loaded;
      onLoaded();
    });
  };
  return {
    read: () => names,
    request,
    find(slug) {
      if (names) return names.get(slug)?.name ?? null;
      request();
      return undefined;
    },
  };
}
