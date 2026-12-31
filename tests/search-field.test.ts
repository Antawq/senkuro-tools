import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createSearchField, showSearchField, type SearchField, type TermSuggestion, type TypedText } from '../utils/shared/search-field';

const FLINS = { name: 'Флинс', note: 'Genshin Impact', term: 'Флинс (Genshin Impact)' };
const FLORA = { name: 'Флора', note: '', term: 'Флора' };

let field: SearchField;
let offered: TermSuggestion[] | null;
let queries: string[];
const suggest = vi.fn<(typed: TypedText) => TermSuggestion[] | null>(() => offered);

const options = () => [...document.querySelectorAll<HTMLButtonElement>('.senkutools-suggestions:not([hidden]) .senkutools-suggestions__option')];
const type = (text: string, caret = text.length) => {
  field.input.focus();
  field.input.value = text;
  field.input.setSelectionRange(caret, caret);
  field.input.dispatchEvent(new Event('input', { bubbles: true }));
};
const press = (key: string) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  field.input.dispatchEvent(event);
  return event;
};

beforeEach(() => {
  document.body.innerHTML = '';
  offered = [FLINS, FLORA];
  queries = [];
  suggest.mockClear();
  field = createSearchField(document.createElement('span'), {
    change: (query) => void queries.push(query),
    retry: vi.fn(),
    enter: vi.fn(),
    leave: vi.fn(),
    suggest,
  });
  document.body.append(field.box);
});

describe('the suggestions of a search field', () => {
  it('are for the name under the caret', () => {
    type('+ Мэттью, - Фл');
    expect(suggest.mock.lastCall?.[0]).toEqual({ text: ' Фл', isLeftOut: true, contextKind: 'any', rest: '+ Мэттью, -' });
    expect(options().map((option) => option.textContent)).toEqual(['ФлинсGenshin Impact', 'Флора']);
    type('+ Мэт, - Флинс', 5);
    expect(suggest.mock.lastCall?.[0].text).toBe(' Мэт');
  });

  it('say what can be asked for as soon as an empty field is entered, not when there is a search in it', () => {
    field.input.focus();
    expect(suggest.mock.lastCall?.[0].text).toBe('');
    expect(options()).toHaveLength(2);
    field.input.blur();
    field.input.value = 'Флинс';
    field.input.focus();
    expect(options()).toEqual([]);
  });

  it('go on after a word that only begins the name', () => {
    offered = [{ name: 'карта:', note: '', term: 'карта:', isPart: true }];
    type('- ка');
    offered = [FLINS];
    press('ArrowDown');
    press('Enter');
    expect(field.input.value).toBe('- карта: ');
    expect(suggest.mock.lastCall?.[0].text).toBe(' карта: ');
    expect(options()).toHaveLength(1);
  });

  it('say so when the list has nothing of the kind, and nothing while that is not known', () => {
    offered = [];
    type('фл');
    expect(document.querySelector('.senkutools-suggestions__message')?.textContent).toBe('Нет в этом списке');
    offered = null;
    type('фли');
    expect(field.input.getAttribute('aria-expanded')).toBe('false');
  });

  it('put the chosen name in place of the typed one and leave the rest of the search as it is', () => {
    type('+ пак: Сладость, - фл');
    options()[0]?.click();
    expect(field.input.value).toBe('+ пак: Сладость, - Флинс (Genshin Impact)');
    expect(queries.at(-1)).toBe(field.input.value);
    expect(options()).toEqual([]);
    type('+ фл, - Акаги', 4);
    options()[1]?.click();
    expect(field.input.value).toBe('+ Флора, - Акаги');
    expect(field.input.selectionStart).toBe('+ Флора'.length);
  });

  it('are walked with the arrows and taken with Enter, which otherwise only closes them', () => {
    type('фл');
    expect(press('ArrowDown').defaultPrevented).toBe(true);
    press('ArrowDown');
    expect(options().map((option) => option.getAttribute('aria-selected'))).toEqual(['false', 'true']);
    expect(field.input.getAttribute('aria-activedescendant')).toBe(options()[1]?.id);
    press('Enter');
    expect(field.input.value).toBe('Флора');
    type('фл');
    press('Enter');
    expect([field.input.value, options().length]).toEqual(['фл', 0]);
    expect(press('Enter').defaultPrevented).toBe(false);
  });

  it('close on Escape, which leaves the text alone the first time, and when the field is left', () => {
    const outer = vi.fn<() => void>();
    document.body.addEventListener('keydown', outer);
    type('фл');
    press('Escape');
    expect([options().length, field.input.value, outer.mock.calls.length]).toEqual([0, 'фл', 0]);
    press('Escape');
    expect(outer).toHaveBeenCalledTimes(1);
    document.body.removeEventListener('keydown', outer);
    type('фл');
    field.input.blur();
    expect(options()).toEqual([]);
  });

  it('come when the list they are read from arrives after the typing, and do not come back by themselves once closed', () => {
    offered = null;
    type('фл');
    expect(options()).toEqual([]);
    offered = [FLINS];
    showSearchField(field, { query: 'фл', hasFailed: false });
    expect(options()).toHaveLength(1);
    press('Escape');
    showSearchField(field, { query: 'фл', hasFailed: false });
    expect(options()).toEqual([]);
  });

  it('tell a screen reader that there is a list and whether it is open', () => {
    expect([field.input.getAttribute('role'), field.input.getAttribute('aria-expanded')]).toEqual(['combobox', 'false']);
    type('фл');
    expect(field.input.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(field.input.getAttribute('aria-controls') ?? '')?.getAttribute('role')).toBe('listbox');
  });
});
