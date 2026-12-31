export interface LateSource<Loaded> {
  read: () => Loaded | null;
  request: () => void;
}

export function createLateSource<Loaded>(load: () => Promise<Loaded>, fallback: Loaded, onLoaded: () => void): LateSource<Loaded> {
  let loaded: Loaded | null = null;
  let isAsked = false;
  return {
    read: () => loaded,
    request() {
      if (isAsked) return;
      isAsked = true;
      void load()
        .then(
          (answer) => {
            loaded = answer;
          },
          (error: unknown) => {
            console.error('SenkuTools: could not load', error);
            loaded ??= fallback;
            isAsked = false;
          }
        )
        .then(onLoaded);
    },
  };
}
