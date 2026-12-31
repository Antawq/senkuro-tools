import { beforeEach, describe, expect, it, vi } from 'vitest';

import { APP_MOUNTED_ATTRIBUTE } from '../utils/shared/app-mounted';
import type { ListChange, LockView } from '../utils/shared/list-filters';
import { LIST_VIEW_ATTRIBUTE, LIST_VIEW_PROTOCOL } from '../utils/shared/list-signal';
import { GUARD_ATTRIBUTE, GUARD_READY } from '../utils/shared/refresh-signal';
import { createModalFilters, syncModalFilters, type ChosenFilters } from '../utils/trades/modal-filters';
import { syncModalRefreshButtons } from '../utils/trades/modal-refresh';
import { syncRangeControl } from '../utils/lists/range-control';

const rowHtml = (slug: string) => `<div class="card-collect-preview"><a class="card-collect" href="/cards/${slug}"></a></div>`;

const STEPS = {
  partner: ['Выбор карточек', ' Выбери до 50 карт, которые хочешь от'],
  own: ['Твои карточки', ' Выбери до 50 карт, которые готов отдать взамен'],
  catalog: ['Выбор карт из общего каталога', ' Выбери до 50 карт, которые хочешь от'],
} as const;

const windowHtml = (step: keyof typeof STEPS = 'partner') => `
  <div class="modal-content modal-content--trade">
    <header class="modal-trade__header"><div class="modal-trade__header-headline"><h4 class="caption">${STEPS[step][0]}</h4><div class="modal-trade__header-hint">${STEPS[step][1]}</div></div></header>
    <div class="modal-trade__body scrollbar">
      <div class="modal-trade__header-form"><div class="v-popper"><button id="sort" type="button">Сортировка</button></div><button id="direction" type="button">Сначала</button></div>
      <div class="modal-trade__body-result">${['wh-felicity-f', 'ych-elka-s'].map(rowHtml).join('')}</div>
    </div>
  </div>`;

const changeList = vi.fn<(toolbar: Element, change: ListChange) => void>();
const sync = () => syncModalFilters(document, { suggest: () => null, changeList });

const show = (step: keyof typeof STEPS = 'partner') => {
  document.body.innerHTML = windowHtml(step);
  sync();
};

const toolbar = () => document.querySelector('.modal-trade__header-form') as HTMLElement;
const lockTrigger = () => document.querySelector<HTMLButtonElement>('.senkutools-lock-filter__trigger');
const searchTrigger = () => document.querySelector<HTMLButtonElement>('.senkutools-modal-search__trigger');
const searchInput = () => document.querySelector<HTMLInputElement>('.senkutools-modal-search__input');
const shardSwitch = () => document.querySelector('.senkutools-shard-switch');
const pressedShards = () => document.querySelector('.senkutools-shard-switch__button[aria-pressed="true"]')?.textContent;

const NOTHING_ASKED: ListChange = { search: '', lock: 'all', shards: 'all' };

const askedOf = (target: Element = toolbar()): ListChange | undefined =>
  changeList.mock.calls.filter(([asked, change]) => asked === target && !('isSearchEntered' in change)).at(-1)?.[1];

const setStep = (step: keyof typeof STEPS) => {
  (document.querySelector('.modal-trade__header .caption') as Element).textContent = STEPS[step][0];
  (document.querySelector('.modal-trade__header-hint') as Element).textContent = STEPS[step][1];
  sync();
};

const chooseLock = (view: LockView) => {
  const radio = [...document.querySelectorAll<HTMLInputElement>('.senkutools-lock-filter__panel input')].find((candidate) => candidate.value === view);
  if (radio) radio.checked = true;
  radio?.dispatchEvent(new Event('change', { bubbles: true }));
};

const chooseShards = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('.senkutools-shard-switch__button')].find((button) => button.textContent === label)?.click();

const type = (text: string) => {
  searchTrigger()?.click();
  const field = searchInput();
  if (!field) return;
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
};

beforeEach(() => {
  changeList.mockClear();
  document.documentElement.setAttribute(APP_MOUNTED_ATTRIBUTE, '');
  document.documentElement.setAttribute(GUARD_ATTRIBUTE, GUARD_READY);
  document.documentElement.setAttribute(LIST_VIEW_ATTRIBUTE, String(LIST_VIEW_PROTOCOL));
  document.body.innerHTML = '';
});

describe('the controls of a trade window', () => {
  it('draws the lock control and the search control on the partner step, in that order, last in the toolbar', () => {
    show('partner');
    expect([...toolbar().children].map((child) => child.className)).toEqual(['v-popper', '', 'senkutools-lock-filter', 'senkutools-modal-search']);
  });

  it('draws only the search control on the own cards step, where the site shows no lock', () => {
    show('own');
    expect(lockTrigger()).toBeNull();
    expect(searchTrigger()).not.toBeNull();
  });

  it('draws neither on the catalog step', () => {
    show('catalog');
    expect(lockTrigger()).toBeNull();
    expect(searchTrigger()).toBeNull();
  });

  it('draws neither when the header is reworded, so a changed site shows no lock control rather than a wrong one', () => {
    document.body.innerHTML = windowHtml('partner').replace('Выбор карточек', 'Выбери карточки');
    sync();
    expect(lockTrigger()).toBeNull();
    expect(searchTrigger()).not.toBeNull();
  });

  it('takes them away when the window moves to the catalog step and brings them back with the choices kept', () => {
    show('partner');
    chooseLock('locked');
    chooseShards('Карты');
    type('фелисити');
    setStep('catalog');
    expect([lockTrigger(), searchTrigger(), shardSwitch()]).toEqual([null, null, null]);
    setStep('partner');
    expect(lockTrigger()?.classList.contains('button--chip')).toBe(true);
    expect(searchInput()?.value).toBe('фелисити');
    expect(pressedShards()).toBe('Карты');
    expect(askedOf()).toEqual({ search: 'фелисити', lock: 'locked', shards: 'cards' });
  });

  it('keeps each window to its own choices', () => {
    document.body.innerHTML = windowHtml('partner') + windowHtml('partner');
    sync();
    chooseLock('locked');
    const [first, second] = [...document.querySelectorAll('.modal-trade__header-form')] as [Element, Element];
    expect(askedOf(first)).toEqual({ ...NOTHING_ASKED, lock: 'locked' });
    expect(askedOf(second)).toEqual(NOTHING_ASKED);
  });

  it('draws nothing in a window that has no toolbar yet, nor before the page script can filter a list', () => {
    document.body.innerHTML = '<div class="modal-content modal-content--trade"><header class="modal-trade__header"></header></div>';
    sync();
    document.documentElement.removeAttribute(GUARD_ATTRIBUTE);
    show('partner');
    expect([lockTrigger(), searchTrigger(), shardSwitch()]).toEqual([null, null, null]);
    expect(changeList).not.toHaveBeenCalled();
  });
});

describe('what a window asks its list for', () => {
  it('is everything until something is chosen', () => {
    show('partner');
    expect(askedOf()).toEqual(NOTHING_ASKED);
  });

  it('is the lock view that is chosen, on the partner step only', () => {
    show('partner');
    chooseLock('unlocked');
    expect(askedOf()).toEqual({ ...NOTHING_ASKED, lock: 'unlocked' });
    setStep('own');
    expect(askedOf()).toEqual(NOTHING_ASKED);
    setStep('partner');
    expect(askedOf()).toEqual({ ...NOTHING_ASKED, lock: 'unlocked' });
  });

  it('is the cards or the shards that are chosen, on both steps', () => {
    show('partner');
    chooseShards('Осколки');
    expect(askedOf()).toEqual({ ...NOTHING_ASKED, shards: 'shards' });
    expect(pressedShards()).toBe('Осколки');
    setStep('own');
    expect(askedOf()).toEqual({ ...NOTHING_ASKED, shards: 'shards' });
    chooseShards('Все');
    expect(askedOf()).toEqual(NOTHING_ASKED);
  });

  it('keeps the shard switch of a window it does not know while the switch hides the shards that called for it', () => {
    document.body.innerHTML = windowHtml('own').replace('Выбери до 50 карт, которые готов отдать взамен', 'для раскола');
    const shard = document.querySelector('.card-collect-preview') as Element;
    shard.classList.add('card-collect-preview--shard');
    sync();
    chooseShards('Карты');
    shard.remove();
    sync();
    expect(pressedShards()).toBe('Карты');
    expect(askedOf()).toEqual({ ...NOTHING_ASKED, shards: 'cards' });
  });

  it('is the text that is typed, and everything again when it is cleared', () => {
    show('own');
    type('Ёлка');
    expect(askedOf()).toEqual({ ...NOTHING_ASKED, search: 'Ёлка' });
    type('');
    expect(askedOf()).toEqual(NOTHING_ASKED);
  });

  it('is asked again when the site draws the toolbar anew', () => {
    show('own');
    type('Ёлка');
    const fresh = toolbar().cloneNode(false) as HTMLElement;
    toolbar().replaceWith(fresh);
    sync();
    expect(searchInput()?.value).toBe('Ёлка');
    expect(askedOf(fresh)).toEqual({ ...NOTHING_ASKED, search: 'Ёлка' });
  });
});

describe('the search field of a window', () => {
  it('is cleared by the first Escape and closed by the second', () => {
    show('own');
    type('Ёлка');
    searchInput()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(askedOf()).toEqual(NOTHING_ASKED);
    expect(searchInput()?.value).toBe('');
    expect((document.querySelector('.senkutools-modal-search__box') as HTMLElement).hidden).toBe(false);
    searchInput()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect((document.querySelector('.senkutools-modal-search__box') as HTMLElement).hidden).toBe(true);
    expect(document.activeElement).toBe(searchTrigger());
  });

  it('tells the list when it is entered and left', () => {
    show('own');
    searchTrigger()?.click();
    expect(changeList).toHaveBeenCalledWith(toolbar(), { isSearchEntered: true });
    searchInput()?.blur();
    expect(changeList).toHaveBeenLastCalledWith(toolbar(), { isSearchEntered: false });
  });
});

describe('a list that could not be read', () => {
  it('gives the whole list back, and offers to try the search again, which it does not do by itself', () => {
    document.body.innerHTML = windowHtml('partner');
    const filters = createModalFilters({ suggest: () => null, changeList });
    filters.sync();
    chooseLock('locked');
    chooseShards('Карты');
    type('Ёлка');
    filters.fail(toolbar());
    const retry = document.querySelector<HTMLButtonElement>('.senkutools-modal-search__retry');
    expect(retry?.hidden).toBe(false);
    expect(askedOf()).toEqual({ search: null, lock: 'all', shards: 'all' });
    expect(pressedShards()).toBe('Все');
    expect(lockTrigger()?.classList.contains('button--chip')).toBe(false);
    retry?.click();
    expect(askedOf()).toEqual({ ...NOTHING_ASKED, search: 'Ёлка' });
    expect(retry?.hidden).toBe(true);
    expect(() => filters.fail(document.createElement('div'))).not.toThrow();
  });

  it('is not a failed search when nothing was typed', () => {
    document.body.innerHTML = windowHtml('partner');
    const filters = createModalFilters({ suggest: () => null, changeList });
    filters.sync();
    chooseLock('locked');
    filters.fail(toolbar());
    expect(document.querySelector<HTMLButtonElement>('.senkutools-modal-search__retry')?.hidden).toBe(true);
    expect(askedOf()).toEqual(NOTHING_ASKED);
  });
});

describe('every toolbar sync together', () => {
  const view = { label: 'Цена', range: null };
  const refreshHost = { isReady: () => true, refresh: () => Promise.resolve('done' as const) };

  const syncEverything = () => {
    syncRangeControl(toolbar(), 'modal-trade__header-form__mob', view, () => undefined);
    syncModalRefreshButtons(refreshHost);
    sync();
  };

  it.each(['partner', 'own'] as const)('add nothing and move nothing on the second pass on the %s step, with a filter on', (step) => {
    document.body.innerHTML = windowHtml(step);
    syncEverything();
    chooseLock(step === 'partner' ? 'unlocked' : 'all');
    type('новая');
    syncEverything();
    const observer = new MutationObserver(() => undefined);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    syncEverything();
    syncEverything();
    expect(observer.takeRecords().map((entry) => [entry.type, (entry.target as Element).className])).toEqual([]);
    observer.disconnect();
  });

  it('settle on one order of the controls whichever of them the toolbar met first', () => {
    document.body.innerHTML = windowHtml('partner');
    syncModalRefreshButtons(refreshHost);
    sync();
    syncRangeControl(toolbar(), null, view, () => undefined);
    expect([...toolbar().children].map((child) => [...child.classList].find((name) => name.startsWith('senkutools-')) ?? '')).toEqual([
      '',
      '',
      'senkutools-price-filter',
      'senkutools-lock-filter',
      'senkutools-modal-search',
      'senkutools-modal-refresh',
    ]);
  });

  it('keep the refresh button last when the window asks for it again after the controls were drawn', () => {
    document.body.innerHTML = windowHtml('partner');
    sync();
    syncModalRefreshButtons(refreshHost);
    expect(toolbar().lastElementChild?.classList.contains('senkutools-modal-refresh')).toBe(true);
    sync();
    expect(toolbar().lastElementChild?.classList.contains('senkutools-modal-refresh')).toBe(true);
    expect(document.querySelector('.senkutools-modal-search')?.nextElementSibling?.classList.contains('senkutools-modal-refresh')).toBe(true);
  });

  it('restores the choices of the last window and reports only what the user chooses', () => {
    const chosen: ChosenFilters[] = [];
    const filters = createModalFilters({ suggest: () => null, changeList, onChoose: (_toolbar, choice) => void chosen.push(choice) });
    document.body.innerHTML = windowHtml('partner');
    filters.restore(toolbar(), { lock: 'unlocked', shards: 'cards' });
    expect(askedOf()).toEqual({ ...NOTHING_ASKED, lock: 'unlocked', shards: 'cards' });
    expect(chosen).toEqual([]);
    chooseLock('locked');
    chooseShards('Осколки');
    expect(chosen).toEqual([{ lock: 'locked' }, { shards: 'shards' }]);
    expect(() => filters.restore(document.createElement('div'), { lock: 'all' })).not.toThrow();
  });
});
