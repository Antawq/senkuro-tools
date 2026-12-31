import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { APP_MOUNTED_ATTRIBUTE } from '../utils/shared/app-mounted';
import type { ListChange } from '../utils/shared/list-filters';
import { LIST_VIEW_ATTRIBUTE, LIST_VIEW_PROTOCOL } from '../utils/shared/list-signal';
import { GUARD_ATTRIBUTE, GUARD_READY } from '../utils/shared/refresh-signal';
import { failInventorySearch, resetInventorySearchState, SEARCH_CLASS, syncInventorySearch } from '../utils/profile/inventory-search';

const CARDS_BODY_HTML = `
  <section class="client-body__item">
    <header class="back">
      <h2 class="caption">Все карточки</h2>
      <div class="back-actions">
        <div class="user-card__filters">
          <button id="direction" class="button button--secondary button--icon"></button>
          <div class="v-popper"></div>
          <div class="senkutools-poster__control"></div>
        </div>
      </div>
    </header>
    <div class="user-cards-grid"><div class="card-collect-preview user-card"></div></div>
  </section>`;

const DECK_BODY_HTML = `
  <div class="card-browse">
    <div class="card-browse__form"><div class="v-popper"></div><button id="direction" class="button"></button></div>
    <div class="card-browse__cnt"><div class="card-browse__cnt-result"><div class="card-collect-preview"></div></div></div>
  </div>`;

const READY_MARKS = { [APP_MOUNTED_ATTRIBUTE]: '', [GUARD_ATTRIBUTE]: GUARD_READY, [LIST_VIEW_ATTRIBUTE]: String(LIST_VIEW_PROTOCOL) };

const markPage = (marks: Record<string, string>) => {
  for (const name of Object.keys(READY_MARKS)) document.documentElement.removeAttribute(name);
  for (const [name, mark] of Object.entries(marks)) document.documentElement.setAttribute(name, mark);
};

const openPage = (path: string, html = CARDS_BODY_HTML) => {
  window.history.pushState({}, '', path);
  document.body.innerHTML = html;
};

const changeList = vi.fn<(toolbar: Element, change: ListChange) => void>();
const sync = () => syncInventorySearch(document, { changeList: changeList, suggest: () => null });
const control = () => document.querySelector<HTMLElement>(`.${SEARCH_CLASS}`);
const input = () => document.querySelector<HTMLInputElement>(`.${SEARCH_CLASS}__input`) as HTMLInputElement;
const clear = () => document.querySelector<HTMLButtonElement>(`.${SEARCH_CLASS}__clear`) as HTMLButtonElement;
const retry = () => document.querySelector<HTMLButtonElement>(`.${SEARCH_CLASS}__retry`) as HTMLButtonElement;
const gridToolbar = () => document.querySelector('.user-card__filters') as Element;
const deckToolbar = () => document.querySelector('.card-browse__form') as Element;

const type = (text: string) => {
  input().value = text;
  input().dispatchEvent(new Event('input'));
};

beforeEach(() => {
  changeList.mockClear();
  resetInventorySearchState();
  markPage(READY_MARKS);
  openPage('/users/phaivroh/cards');
});

afterEach(() => {
  resetInventorySearchState();
  markPage({});
  document.body.innerHTML = '';
});

describe('the search of the cards page', () => {
  it('stands open before the poster control', () => {
    sync();
    expect(control()?.classList.contains(`${SEARCH_CLASS}--open`)).toBe(true);
    expect(input().placeholder).toBe('Имя персонажа...');
    expect(control()?.nextElementSibling?.classList.contains('senkutools-poster__control')).toBe(true);
  });

  it('asks the list for what is typed, and for the whole list when it is cleared', () => {
    sync();
    type('фели');
    expect(changeList).toHaveBeenLastCalledWith(gridToolbar(), { search: 'фели' });
    expect(clear().hidden).toBe(false);
    clear().click();
    expect(changeList).toHaveBeenCalledWith(gridToolbar(), { search: '' });
    expect(input().value).toBe('');
    expect(clear().hidden).toBe(true);
    expect(document.activeElement).toBe(input());
  });

  it('tells the list when the field is entered and left', () => {
    sync();
    input().focus();
    expect(changeList).toHaveBeenLastCalledWith(gridToolbar(), { isSearchEntered: true });
    input().blur();
    expect(changeList).toHaveBeenLastCalledWith(gridToolbar(), { isSearchEntered: false });
  });

  it('is cleared by Escape, and an empty field lets Escape through', () => {
    sync();
    type('фели');
    const escape = () => new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    const first = escape();
    input().dispatchEvent(first);
    expect([input().value, first.defaultPrevented]).toEqual(['', true]);
    const second = escape();
    input().dispatchEvent(second);
    expect(second.defaultPrevented).toBe(false);
  });

  it('asks again for the text it holds when the site draws the toolbar anew', () => {
    sync();
    type('фели');
    openPage('/users/phaivroh/cards');
    changeList.mockClear();
    sync();
    expect(input().value).toBe('фели');
    expect(changeList).toHaveBeenLastCalledWith(gridToolbar(), { search: 'фели' });
  });

  it('starts empty on the cards of another person', () => {
    sync();
    type('фели');
    openPage('/users/chu/cards');
    sync();
    expect(input().value).toBe('');
    expect(changeList).toHaveBeenLastCalledWith(gridToolbar(), { search: '' });
  });

  it('offers to try again after a failure, and does not ask by itself until then', () => {
    sync();
    type('фели');
    expect(retry().hidden).toBe(true);
    failInventorySearch(gridToolbar());
    expect(retry().hidden).toBe(false);
    expect(input().getAttribute('aria-invalid')).toBe('true');
    changeList.mockClear();
    sync();
    expect(changeList).toHaveBeenLastCalledWith(gridToolbar(), { search: null });
    retry().click();
    expect(changeList).toHaveBeenLastCalledWith(gridToolbar(), { search: 'фели' });
    expect(retry().hidden).toBe(true);
    expect(input().hasAttribute('aria-invalid')).toBe(false);
  });

  it('forgets the failure when the text changes, and ignores the failure of a toolbar it does not know', () => {
    sync();
    type('фели');
    failInventorySearch(document.createElement('div'));
    expect(retry().hidden).toBe(true);
    failInventorySearch(gridToolbar());
    type('фелис');
    expect(retry().hidden).toBe(true);
    expect(changeList).toHaveBeenLastCalledWith(gridToolbar(), { search: 'фелис' });
  });

  it.each([
    ['before the site has mounted', { [GUARD_ATTRIBUTE]: GUARD_READY, [LIST_VIEW_ATTRIBUTE]: '2' }],
    ['without the page script', { [APP_MOUNTED_ATTRIBUTE]: '' }],
    ['with a page script that cannot leave rows out', { [APP_MOUNTED_ATTRIBUTE]: '', [GUARD_ATTRIBUTE]: GUARD_READY }],
  ])('is not drawn %s', (_when, marks) => {
    markPage(marks);
    sync();
    expect(control()).toBeNull();
  });

  it('is not drawn on another page of the profile', () => {
    openPage('/users/phaivroh');
    sync();
    expect(control()).toBeNull();
  });
});

describe('the search of the deck builder', () => {
  it('stands last in the toolbar and asks the list of the deck builder', () => {
    openPage('/decks/create', DECK_BODY_HTML);
    sync();
    expect(deckToolbar().lastElementChild).toBe(control());
    type('саске');
    expect(changeList).toHaveBeenLastCalledWith(deckToolbar(), { search: 'саске' });
  });

  it('leaves with the card list', () => {
    openPage('/decks/create', DECK_BODY_HTML);
    sync();
    document.querySelector('.card-browse__cnt')?.remove();
    sync();
    expect(control()).toBeNull();
  });

  it('starts empty whatever was typed on the cards page', () => {
    sync();
    type('фели');
    openPage('/decks/create', DECK_BODY_HTML);
    sync();
    expect(input().value).toBe('');
  });
});
