import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createSelection, type Selection, type SelectionHost } from '../utils/selection/selection';
import { APP_MOUNTED_ATTRIBUTE } from '../utils/shared/app-mounted';
import { keptRowsSignal, SELECTION_CHANGED_EVENT, wantedRowsSignal } from '../utils/shared/selection-signal';
import { DEFAULT_SETTINGS } from '../utils/shared/settings';
import { databaseOf } from './helpers/database';
import { createSelectionHost } from './helpers/selection-host';
import { installSiteSelection, selectedSlugs, type SiteSelection } from './helpers/site-selection';

const database = databaseOf({
  'alpha-f': { price: 1, name: 'Альфа', rank: 'F' },
  'beta-f': { price: 2.5, name: 'Бета', rank: 'F' },
});
const inputs = { database, names: null, packs: null, settings: { ...DEFAULT_SETTINGS, commission: false } };

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const rowHtml = (slug: string, isSelected = false, isShard = false) =>
  `<div class="card-collect-preview user-card${isSelected ? ' user-card--selected' : ''}${isShard ? ' card-collect-preview--shard' : ''}"><a class="card-collect" href="/cards/${slug}"></a></div>`;

const openPage = (...rows: string[]) => {
  document.body.innerHTML = `<section><header></header><div class="user-cards-grid">${rows.join('')}<div class="sentinel"></div></div></section><footer></footer>`;
};

const grid = () => document.querySelector('.user-cards-grid') as HTMLElement;
const rows = () => [...document.querySelectorAll<HTMLElement>('.user-cards-grid > .user-card')];
const bar = () => document.querySelector<HTMLElement>('.senkutools-selection');
const summary = () => [...document.querySelectorAll('.senkutools-selection-summary > *')].map((line) => line.textContent).join(' ');
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('.senkutools-selection button')].find(
    (candidate) => candidate.textContent === label || candidate.getAttribute('aria-label') === label
  );
const foundButton = () => document.querySelector<HTMLButtonElement>('.senkutools-selection-found');
const viewToggle = () => document.querySelector<HTMLButtonElement>('.senkutools-selection__toggle');
const note = () => document.querySelector('.senkutools-selection-note')?.textContent;
const keptOf = () => rows().map((row) => row.hasAttribute('data-senkutools-kept'));

const toggleOnClick = () => {
  for (const row of rows()) row.addEventListener('click', () => row.classList.toggle('user-card--selected'));
};

let host: SelectionHost;
let selection: Selection;
let changes: number;
const countChange = () => {
  changes += 1;
};

const sendKept = (count: number) => selection.handleKeptRows(new CustomEvent(keptRowsSignal.name, { detail: keptRowsSignal.encode({ count }) }));
const sync = () => selection.sync(inputs);

beforeEach(() => {
  changes = 0;
  document.addEventListener(SELECTION_CHANGED_EVENT, countChange);
  document.documentElement.setAttribute(APP_MOUNTED_ATTRIBUTE, '');
  document.body.innerHTML = '';
  host = createSelectionHost();
  selection = createSelection(document, host);
});

afterEach(() => {
  document.removeEventListener(SELECTION_CHANGED_EVENT, countChange);
  selection.dispose();
});

describe('the bar of the selection', () => {
  it('stands after the grid while cards are selected, says how many and what they are worth, and goes with the last of them', () => {
    openPage(rowHtml('alpha-f'), rowHtml('beta-f'));
    sync();
    expect(bar()).toBeNull();
    rows().forEach((row) => row.classList.add('user-card--selected'));
    sync();
    sync();
    expect(document.querySelectorAll('.senkutools-selection')).toHaveLength(1);
    expect(grid().nextElementSibling).toBe(bar());
    expect(summary()).toBe('Выбрано: 2 3.5F');
    rows().forEach((row) => row.classList.remove('user-card--selected'));
    sync();
    expect(bar()).toBeNull();
  });

  it('marks a sum that counts a card without a price', () => {
    openPage(rowHtml('alpha-f', true), rowHtml('stranger-f', true));
    sync();
    expect(summary()).toMatch(/^Выбрано: 2 .+F\?$/);
  });

  it('waits for the site to take the page over', () => {
    document.documentElement.removeAttribute(APP_MOUNTED_ATTRIBUTE);
    openPage(rowHtml('alpha-f', true));
    sync();
    expect(bar()).toBeNull();
  });

  it('asks for a new look when the site marks a card or takes the mark off', async () => {
    openPage(rowHtml('alpha-f'));
    sync();
    expect(host.schedule).not.toHaveBeenCalled();
    rows()[0]?.classList.add('user-card--selected');
    await settle();
    expect(host.schedule).toHaveBeenCalled();
  });

  it('follows the grid the site draws anew', async () => {
    openPage(rowHtml('alpha-f'));
    sync();
    openPage(rowHtml('beta-f'));
    sync();
    rows()[0]?.classList.add('user-card--selected');
    await settle();
    expect(host.schedule).toHaveBeenCalled();
  });

  it('takes every mark off, those of the cards out of sight too', () => {
    openPage(rowHtml('alpha-f', true), rowHtml('beta-f'), rowHtml('gamma-f', true));
    toggleOnClick();
    sendKept(1);
    sync();
    button('Очистить выделение')?.click();
    expect(document.querySelectorAll('.user-card--selected')).toHaveLength(0);
  });
});

describe('the selected cards the shown list lacks', () => {
  it('are the last rows of the grid, and are marked so the page can hide them', () => {
    openPage(rowHtml('found-f'), rowHtml('alpha-f', true), rowHtml('beta-f', true));
    sendKept(2);
    sync();
    expect(keptOf()).toEqual([false, true, true]);
    expect(summary()).toMatch(/^Выбрано: 2/);
    sendKept(0);
    sync();
    expect(keptOf()).toEqual([false, false, false]);
  });

  it('are given back to the list once they are no longer selected', () => {
    openPage(rowHtml('found-f'), rowHtml('alpha-f', true), rowHtml('beta-f', true));
    sendKept(2);
    sync();
    expect(changes).toBe(0);
    rows()[2]?.classList.remove('user-card--selected');
    sync();
    sync();
    expect(changes).toBe(1);
  });

  it('leave a note when they are all the grid has, unless the list already says so', () => {
    openPage(rowHtml('alpha-f', true));
    sendKept(1);
    sync();
    expect(note()).toBe('Нет карточек');
    document.querySelector('section')?.insertAdjacentHTML('beforeend', '<div class="senkutools-price-filter__empty">Персонаж не найден</div>');
    sync();
    expect(note()).toBeUndefined();
  });
});

describe('looking at the selected cards only', () => {
  const only = () => grid().getAttribute('data-senkutools-selection');

  it('is turned on and off by one button', () => {
    openPage(rowHtml('found-f'), rowHtml('alpha-f', true));
    sendKept(1);
    sync();
    expect(only()).toBeNull();
    viewToggle()?.click();
    expect(only()).toBe('only');
    expect(note()).toBeUndefined();
    viewToggle()?.click();
    expect(only()).toBeNull();
  });

  it('ends with the last selected card', () => {
    openPage(rowHtml('alpha-f', true));
    sync();
    viewToggle()?.click();
    rows()[0]?.classList.remove('user-card--selected');
    sync();
    expect(only()).toBeNull();
    rows()[0]?.classList.add('user-card--selected');
    sync();
    expect(only()).toBeNull();
    expect(viewToggle()?.getAttribute('aria-pressed')).toBe('false');
  });
});

describe('the poster of the selected cards', () => {
  it('is one press away where the page can make one', () => {
    openPage(rowHtml('alpha-f', true));
    sync();
    expect(button('Постер')?.hidden).toBe(true);
    const open = vi.fn<() => void>();
    host.findPosterAction = () => open;
    sync();
    expect(button('Постер')?.hidden).toBe(false);
    button('Постер')?.click();
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('a range of cards', () => {
  const click = (index: number, isShift = false) => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: isShift });
    Object.defineProperty(event, 'isTrusted', { value: true });
    rows()[index]?.querySelector('a')?.dispatchEvent(event);
    return event;
  };
  const selectedRows = () => rows().map((row) => row.classList.contains('user-card--selected'));

  beforeEach(() => {
    openPage(...['a', 'b', 'c', 'd', 'e'].map((slug) => rowHtml(slug)));
    toggleOnClick();
    document.addEventListener('click', selection.handleClick, true);
  });

  afterEach(() => document.removeEventListener('click', selection.handleClick, true));

  it('is selected with Shift from the last card that was pressed, in either direction', () => {
    click(1);
    const event = click(3, true);
    expect(event.defaultPrevented).toBe(true);
    expect(selectedRows()).toEqual([false, true, true, true, false]);
    click(0, true);
    expect(selectedRows()).toEqual([true, true, true, true, false]);
  });

  it('is left to the site while nothing is selected, so Shift keeps its meaning on a link', () => {
    const event = click(2, true);
    expect(event.defaultPrevented).toBe(false);
  });

  it('skips the cards that are out of sight', () => {
    sendKept(1);
    click(1);
    rows()[4]?.classList.add('user-card--selected');
    sync();
    click(3, true);
    expect(selectedRows()).toEqual([false, true, true, true, true]);
    rows()[4]?.classList.remove('user-card--selected');
    click(0, true);
    expect(selectedRows()[4]).toBe(false);
  });
});

describe('choosing cards after the poster button', () => {
  let site: SiteSelection;

  const press = (index: number) => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'isTrusted', { value: true });
    rows()[index]?.querySelector('a')?.dispatchEvent(event);
    return event;
  };

  const open = (...slugs: string[]) => {
    openPage(...slugs.map((slug) => rowHtml(slug)));
    document.addEventListener('click', selection.handleClick, true);
    site = installSiteSelection();
  };

  beforeEach(() => vi.useFakeTimers());

  afterEach(() => {
    document.removeEventListener('click', selection.handleClick, true);
    site.remove();
    vi.useRealTimers();
  });

  it('opens the selection before a card is chosen, and says what to do', () => {
    open('alpha-f');
    selection.setPicking(true);
    sync();
    expect(summary()).toBe('Выбрано: 0 Нажимайте на карты');
    expect(viewToggle()?.disabled).toBe(true);
    expect(button('Постер')?.hidden).toBe(true);
    expect(selection.isPicking()).toBe(true);
  });

  it('selects by a plain press from the first card on, and opens none of them', () => {
    open('alpha-f', 'beta-f');
    selection.setPicking(true);
    sync();
    expect(press(0).defaultPrevented).toBe(true);
    vi.runAllTimers();
    press(1);
    vi.runAllTimers();
    expect(selectedSlugs()).toEqual(['alpha-f', 'beta-f']);
    expect(site.opened).toEqual([]);
  });

  it('leaves the cards to the site while nothing is being chosen', () => {
    open('alpha-f');
    sync();
    expect(press(0).defaultPrevented).toBe(false);
    expect(site.opened).toEqual(['alpha-f']);
  });

  it('stays open when the last card is taken off, and closes on the cross', () => {
    open('alpha-f');
    selection.setPicking(true);
    sync();
    press(0);
    vi.runAllTimers();
    sync();
    press(0);
    vi.runAllTimers();
    sync();
    expect(summary()).toBe('Выбрано: 0 Нажимайте на карты');
    button('Очистить выделение')?.click();
    sync();
    expect(bar()).toBeNull();
    expect(selection.isPicking()).toBe(false);
  });

  it('ends with the page', () => {
    open('alpha-f');
    selection.setPicking(true);
    selection.leave();
    sync();
    expect(bar()).toBeNull();
  });
});

describe('selecting what a search found', () => {
  let site: SiteSelection;
  let wanted: string[][];
  const noteWanted = (event: Event) => {
    wanted.push(wantedRowsSignal.read(event)?.keys ?? []);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    wanted = [];
    document.addEventListener(wantedRowsSignal.name, noteWanted);
  });

  afterEach(() => {
    document.removeEventListener(wantedRowsSignal.name, noteWanted);
    site.remove();
    vi.useRealTimers();
  });

  const open = (...slugs: string[]) => {
    openPage(...slugs.map((slug) => rowHtml(slug)));
    site = installSiteSelection();
    selection.setPicking(true);
    sync();
  };
  const selectAll = () => {
    foundButton()?.click();
    vi.runAllTimers();
    sync();
  };

  it('is offered for what a search found, says how many are left, and goes once they are taken', () => {
    open('alpha-f', 'beta-f');
    expect(foundButton()?.hidden).toBe(true);
    const found = ['alpha-f:0', 'beta-f:0'];
    host.readFoundKeys = () => found;
    rows()[0]?.classList.add('user-card--selected');
    site.select('alpha-f');
    sync();
    expect(foundButton()?.textContent).toBe('Выделить найденные: 1');
    selectAll();
    expect(selectedSlugs()).toEqual(['alpha-f', 'beta-f']);
    expect(foundButton()?.hidden).toBe(true);
    expect(wanted).toEqual([]);
  });

  it('takes everything a search found, the cards that are not on the page yet too', () => {
    const found = ['alpha-f:0', 'beta-f:0', 'gamma-f:0'];
    host.readFoundKeys = () => found;
    open('alpha-f');
    selectAll();
    expect(wanted).toEqual([found]);
    expect(selectedSlugs()).toEqual([]);
    grid().insertAdjacentHTML('beforeend', rowHtml('beta-f') + rowHtml('gamma-f'));
    sendKept(2);
    sync();
    vi.advanceTimersByTime(100);
    sync();
    expect(changes).toBe(0);
    vi.runAllTimers();
    sync();
    expect(selectedSlugs()).toEqual(['alpha-f', 'beta-f', 'gamma-f']);
    expect(keptOf()).toEqual([false, true, true]);
    expect(changes).toBe(0);
  });

  it('keeps the rows that came until the site has marked them', () => {
    const found = ['alpha-f:0', 'beta-f:0'];
    host.readFoundKeys = () => found;
    open('alpha-f');
    rows()[0]?.classList.add('user-card--selected');
    site.select('alpha-f');
    sync();
    foundButton()?.click();
    grid().insertAdjacentHTML('beforeend', rowHtml('beta-f'));
    sendKept(1);
    sync();
    expect(changes).toBe(0);
    vi.runAllTimers();
    sync();
    expect(selectedSlugs()).toEqual(['alpha-f', 'beta-f']);
    expect(keptOf()).toEqual([false, true]);
    expect(changes).toBe(0);
  });

  it('forgets what it waited for when the search changes', () => {
    let found = ['alpha-f:0', 'beta-f:0'];
    host.readFoundKeys = () => found;
    open('alpha-f');
    selectAll();
    found = ['alpha-f:0'];
    sync();
    grid().insertAdjacentHTML('beforeend', rowHtml('beta-f'));
    sync();
    vi.runAllTimers();
    expect(selectedSlugs()).toEqual([]);
  });

  it('takes many found cards in batches, so the page is never busy for long', () => {
    const slugs = Array.from({ length: 201 }, (_, index) => `card-${index}-f`);
    const found = slugs.map((slug) => `${slug}:0`);
    host.readFoundKeys = () => found;
    open(...slugs);
    selectAll();
    expect(selectedSlugs()).toEqual(slugs.slice(0, 200));
    selectAll();
    expect(selectedSlugs()).toEqual(slugs);
    expect(foundButton()?.hidden).toBe(true);
  });
});
