const LONG_PRESS_MS = 300;
const RELEASE_MS = 10;
const MOVE_LIMIT_PX = 10;
const GRID = '.user-cards-grid';
const ROW = `${GRID} > .user-card`;

export interface SiteSelection {
  opened: string[];
  select: (slug: string) => void;
  remove: () => void;
}

const slugOf = (row: Element): string => row.querySelector('a')?.getAttribute('href')?.split('/').pop() ?? '';

const keyOf = (row: Element): string => `${slugOf(row)}${row.classList.contains('card-collect-preview--shard') ? ':1' : ''}`;

export const selectedSlugs = (): string[] => [...document.querySelectorAll(`${ROW}.user-card--selected`)].map(slugOf);

export function installSiteSelection(): SiteSelection {
  const selected = new Set<string>();
  const opened: string[] = [];
  let isReleased = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let startX = 0;

  const toggle = (row: Element): void => {
    const key = keyOf(row);
    if (!selected.delete(key)) selected.add(key);
    setTimeout(() => row.classList.toggle('user-card--selected', selected.has(key)));
  };
  const rowOf = (event: Event): Element | null => (event.target instanceof Element ? event.target.closest(ROW) : null);
  const handlers: Record<string, (event: Event) => void> = {
    pointerdown: (event) => {
      const row = rowOf(event);
      if (!row) return;
      startX = (event as PointerEvent).clientX;
      timer = setTimeout(() => {
        isReleased = false;
        toggle(row);
      }, LONG_PRESS_MS);
    },
    pointermove: (event) => {
      if (Math.abs((event as PointerEvent).clientX - startX) > MOVE_LIMIT_PX) clearTimeout(timer);
    },
    pointerup: () => {
      clearTimeout(timer);
      setTimeout(() => {
        isReleased = true;
      }, RELEASE_MS);
    },
  };
  const handleClick = (event: Event): void => {
    const row = rowOf(event);
    if (!row || !isReleased) return;
    if (selected.size > 0) toggle(row);
    else opened.push(slugOf(row));
  };

  const grid = document.querySelector(GRID);
  for (const [name, handler] of Object.entries(handlers)) grid?.addEventListener(name, handler);
  document.addEventListener('click', handleClick, true);
  return {
    opened,
    select: (slug) => void selected.add(slug),
    remove: () => {
      clearTimeout(timer);
      document.removeEventListener('click', handleClick, true);
    },
  };
}
