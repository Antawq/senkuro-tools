import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { APP_MOUNTED_ATTRIBUTE } from '../utils/shared/app-mounted';
import { PRICE_VIEW_ATTRIBUTE, PRICE_VIEW_PROTOCOL } from '../utils/shared/price-signal';
import { GUARD_ATTRIBUTE, GUARD_READY } from '../utils/shared/refresh-signal';
import {
  failInventorySearch,
  findCardsSlug,
  isInventorySearchMissing,
  resetInventorySearchState,
  SEARCH_CLASS,
  syncInventorySearch,
} from '../utils/profile/inventory-search';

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

const READY_MARKS = { [APP_MOUNTED_ATTRIBUTE]: '', [GUARD_ATTRIBUTE]: GUARD_READY, [PRICE_VIEW_ATTRIBUTE]: String(PRICE_VIEW_PROTOCOL) };

const markPage = (marks: Record<string, string>) => {
  for (const name of Object.keys(READY_MARKS)) document.documentElement.removeAttribute(name);
  for (const [name, mark] of Object.entries(marks)) document.documentElement.setAttribute(name, mark);
};

const openPage = (path: string, html = CARDS_BODY_HTML) => {
  window.history.pushState({}, '', path);
  document.body.innerHTML = html;
};

const search = vi.fn<(toolbar: Element, query: string) => void>();
const enter = vi.fn<(toolbar: Element) => void>();
const leave = vi.fn<(toolbar: Element) => void>();
const sync = () => syncInventorySearch(document, { search, enter, leave });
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
  search.mockClear();
  resetInventorySearchState();
  markPage(READY_MARKS);
  openPage('/users/phaivroh/cards');
});

afterEach(() => {
  resetInventorySearchState();
  markPage({});
  document.body.innerHTML = '';
});

describe('findCardsSlug', () => {
  it('extracts the slug from the cards page alone', () => {
    expect(findCardsSlug('/users/phaivroh/cards')).toBe('phaivroh');
    expect(findCardsSlug('/users/@12345/cards/')).toBe('@12345');
    expect(findCardsSlug('/users/settings/cards')).toBeNull();
    expect(findCardsSlug('/users/phaivroh')).toBeNull();
  });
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
    expect(search).toHaveBeenLastCalledWith(gridToolbar(), 'фели');
    expect(clear().hidden).toBe(false);
    clear().click();
    expect(search).toHaveBeenLastCalledWith(gridToolbar(), '');
    expect(input().value).toBe('');
    expect(clear().hidden).toBe(true);
    expect(document.activeElement).toBe(input());
  });

  it('tells the list when the field is entered and left', () => {
    sync();
    input().focus();
    expect(enter).toHaveBeenLastCalledWith(gridToolbar());
    input().blur();
    expect(leave).toHaveBeenLastCalledWith(gridToolbar());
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
    search.mockClear();
    sync();
    expect(input().value).toBe('фели');
    expect(search).toHaveBeenLastCalledWith(gridToolbar(), 'фели');
  });

  it('starts empty on the cards of another person', () => {
    sync();
    type('фели');
    openPage('/users/chu/cards');
    sync();
    expect(input().value).toBe('');
    expect(search).toHaveBeenLastCalledWith(gridToolbar(), '');
  });

  it('offers to try again after a failure, and does not ask by itself until then', () => {
    sync();
    type('фели');
    expect(retry().hidden).toBe(true);
    failInventorySearch(gridToolbar());
    expect(retry().hidden).toBe(false);
    expect(input().getAttribute('aria-invalid')).toBe('true');
    search.mockClear();
    sync();
    expect(search).toHaveBeenLastCalledWith(gridToolbar(), '');
    retry().click();
    expect(search).toHaveBeenLastCalledWith(gridToolbar(), 'фели');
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
    expect(search).toHaveBeenLastCalledWith(gridToolbar(), 'фелис');
  });

  it.each([
    ['before the site has mounted', { [GUARD_ATTRIBUTE]: GUARD_READY, [PRICE_VIEW_ATTRIBUTE]: '2' }],
    ['without the page script', { [APP_MOUNTED_ATTRIBUTE]: '' }],
    ['with a page script that cannot leave rows out', { [APP_MOUNTED_ATTRIBUTE]: '', [GUARD_ATTRIBUTE]: GUARD_READY }],
  ])('is not drawn %s, and is not missed either', (_when, marks) => {
    markPage(marks);
    expect(isInventorySearchMissing(document)).toBe(false);
    sync();
    expect(control()).toBeNull();
  });

  it('is not drawn on another page of the profile', () => {
    openPage('/users/phaivroh');
    sync();
    expect(control()).toBeNull();
  });

  it('is missed until it is drawn', () => {
    expect(isInventorySearchMissing(document)).toBe(true);
    sync();
    expect(isInventorySearchMissing(document)).toBe(false);
  });
});

describe('the search of the deck builder', () => {
  it('stands last in the toolbar and asks the list of the deck builder', () => {
    openPage('/decks/create', DECK_BODY_HTML);
    expect(isInventorySearchMissing(document)).toBe(true);
    sync();
    expect(deckToolbar().lastElementChild).toBe(control());
    type('саске');
    expect(search).toHaveBeenLastCalledWith(deckToolbar(), 'саске');
    expect(isInventorySearchMissing(document)).toBe(false);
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
