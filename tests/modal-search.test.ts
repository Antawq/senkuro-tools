import { beforeEach, describe, expect, it, vi } from 'vitest';

import { normalizeText, searchWordsOf } from '../utils/shared/card-search';
import { SEARCH_TEXT } from '../utils/shared/search-field';
import { removeSearchControl, syncSearchControl, type ModalSearchHost, type ModalSearchView } from '../utils/trades/modal-search';

describe('normalizeText and searchWordsOf', () => {
  it('lowers the case and reads ё as е', () => {
    expect(normalizeText('ЁЛКА Ёж')).toBe('елка еж');
  });

  it('splits a query into its words, whatever the spaces around them', () => {
    expect(searchWordsOf('  Фелисити   ведьм ')).toEqual(['фелисити', 'ведьм']);
    expect(searchWordsOf('   ')).toEqual([]);
    expect(searchWordsOf('')).toEqual([]);
  });
});

const toolbarHtml = (extra = '') => `<div class="modal-trade__header-form"><button id="sort">По дате получения</button>${extra}</div>`;

const toolbar = () => document.querySelector('.modal-trade__header-form') as HTMLElement;
const wrapper = () => document.querySelector<HTMLElement>('.senkutools-modal-search');
const trigger = () => document.querySelector<HTMLButtonElement>('.senkutools-modal-search__trigger');
const box = () => document.querySelector<HTMLElement>('.senkutools-modal-search__box');
const input = () => document.querySelector<HTMLInputElement>('.senkutools-modal-search__input');
const clearButton = () => document.querySelector<HTMLButtonElement>('.senkutools-modal-search__clear');
const closeButton = () => document.querySelector<HTMLButtonElement>('.senkutools-modal-search__close');

const draw = (initial: Partial<ModalSearchView> = {}) => {
  let view: ModalSearchView = { query: '', isOpen: false, hasFailed: false, ...initial };
  const queries: string[] = [];
  const toggles: boolean[] = [];
  const retry = vi.fn();
  const host: ModalSearchHost = {
    change: (query) => {
      queries.push(query);
      view = { ...view, query };
      syncSearchControl(toolbar(), view, host);
    },
    toggle: (isOpen) => {
      toggles.push(isOpen);
      view = { ...view, isOpen };
      syncSearchControl(toolbar(), view, host);
    },
    retry,
    enter: vi.fn(),
    leave: vi.fn(),
    suggest: () => null,
  };
  syncSearchControl(toolbar(), view, host);
  return { queries, toggles, retry, view: () => view };
};

const type = (text: string) => {
  const field = input();
  if (!field) return;
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
};

const press = (key: string) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  input()?.dispatchEvent(event);
  return event;
};

beforeEach(() => {
  document.body.innerHTML = toolbarHtml();
});

describe('the search control', () => {
  it('stands last in the toolbar and shows only its icon button while it is closed', () => {
    draw();
    expect(toolbar().lastElementChild).toBe(wrapper());
    expect(trigger()?.className).toBe('button button--secondary button--icon button-size--md senkutools-modal-search__trigger');
    expect(trigger()?.title).toBe('Поиск персонажа');
    expect(trigger()?.getAttribute('aria-label')).toBe('Поиск персонажа');
    expect(trigger()?.hidden).toBe(false);
    expect(box()?.hidden).toBe(true);
    expect(wrapper()?.classList.contains('senkutools-modal-search--open')).toBe(false);
  });

  it('stands before the refresh button of the window', () => {
    document.body.innerHTML = toolbarHtml('<button class="button senkutools-modal-refresh"></button>');
    draw();
    expect(wrapper()?.nextElementSibling?.classList.contains('senkutools-modal-refresh')).toBe(true);
  });

  it('opens on the trigger and puts the focus into the field', () => {
    const { toggles } = draw();
    trigger()?.click();
    expect(toggles).toEqual([true]);
    expect(box()?.hidden).toBe(false);
    expect(trigger()?.hidden).toBe(true);
    expect(wrapper()?.classList.contains('senkutools-modal-search--open')).toBe(true);
    expect(document.activeElement).toBe(input());
  });

  it('names its field, its placeholder and its two buttons', () => {
    draw({ query: '', isOpen: true });
    expect(input()?.placeholder).toBe('Имя персонажа...');
    input()?.focus();
    expect(input()?.placeholder).toBe('+ Мэттью, + Кагуя, - Акаги');
    input()?.blur();
    expect(input()?.placeholder).toBe('Имя персонажа...');
    expect(input()?.spellcheck).toBe(false);
    expect(input()?.getAttribute('aria-label')).toBe('Имя персонажа');
    expect(input()?.type).toBe('text');
    expect(clearButton()?.title).toBe('Очистить');
    expect(closeButton()?.title).toBe('Закрыть поиск');
    expect(SEARCH_TEXT.open).toBe('Поиск персонажа');
  });

  it('draws an open view with its query and without taking the focus', () => {
    const outside = document.createElement('button');
    document.body.append(outside);
    outside.focus();
    draw({ query: 'ведьм', isOpen: true });
    expect(box()?.hidden).toBe(false);
    expect(input()?.value).toBe('ведьм');
    expect(clearButton()?.hidden).toBe(false);
    expect(document.activeElement).toBe(outside);
  });

  it('reports every change of the text and shows the clear button only while there is text', () => {
    const { queries } = draw({ query: '', isOpen: true });
    expect(clearButton()?.hidden).toBe(true);
    type('Ф');
    type('Фе');
    expect(queries).toEqual(['Ф', 'Фе']);
    expect(clearButton()?.hidden).toBe(false);
    type('');
    expect(clearButton()?.hidden).toBe(true);
  });

  it('clears the text on the clear button and keeps the field open with the focus in it', () => {
    const { queries, toggles } = draw({ query: 'ведьм', isOpen: true });
    clearButton()?.click();
    expect(queries).toEqual(['']);
    expect(toggles).toEqual([]);
    expect(input()?.value).toBe('');
    expect(document.activeElement).toBe(input());
  });

  it('closes on the close button, clearing the text and giving the focus to the trigger', () => {
    const { queries, toggles, view } = draw({ query: 'ведьм', isOpen: true });
    closeButton()?.click();
    expect(queries).toEqual(['']);
    expect(toggles).toEqual([false]);
    expect(view()).toEqual({ query: '', isOpen: false, hasFailed: false });
    expect(box()?.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger());
  });

  it('clears on the first Escape and closes on the second, and the window of the site, which closes on Escape, never hears either', () => {
    const { queries, toggles } = draw({ query: 'ведьм', isOpen: true });
    const reached = vi.fn();
    document.body.addEventListener('keydown', reached);
    const first = press('Escape');
    expect(queries).toEqual(['']);
    expect(toggles).toEqual([]);
    expect(first.defaultPrevented).toBe(true);
    const second = press('Escape');
    expect(toggles).toEqual([false]);
    expect(second.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(trigger());
    expect(reached).not.toHaveBeenCalled();
  });

  it('treats Escape on the buttons of the open field like Escape in the field, and lets Escape through while the field is closed', () => {
    const { queries, toggles } = draw({ query: 'ведьм', isOpen: true });
    const reached = vi.fn();
    document.body.addEventListener('keydown', reached);
    const onButton = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    closeButton()?.dispatchEvent(onButton);
    expect(queries).toEqual(['']);
    expect(onButton.defaultPrevented).toBe(true);
    closeButton()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(toggles).toEqual([false]);
    const closed = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    trigger()?.dispatchEvent(closed);
    expect(closed.defaultPrevented).toBe(false);
    expect(reached).toHaveBeenCalledOnce();
  });

  it('lets every other key reach the window of the site untouched', () => {
    draw({ query: '', isOpen: true });
    const reached = vi.fn();
    document.body.addEventListener('keydown', reached);
    const event = press('a');
    expect(event.defaultPrevented).toBe(false);
    expect(reached).toHaveBeenCalledOnce();
  });

  it('adds nothing to a toolbar it already stands in, however often it syncs', () => {
    draw({ query: 'ведьм', isOpen: true });
    const observer = new MutationObserver(() => undefined);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    const host: ModalSearchHost = { change: vi.fn(), toggle: vi.fn(), retry: vi.fn(), enter: vi.fn(), leave: vi.fn(), suggest: () => null };
    syncSearchControl(toolbar(), { query: 'ведьм', isOpen: true, hasFailed: false }, host);
    syncSearchControl(toolbar(), { query: 'ведьм', isOpen: true, hasFailed: false }, host);
    expect(document.querySelectorAll('.senkutools-modal-search')).toHaveLength(1);
    expect(observer.takeRecords()).toEqual([]);
    observer.disconnect();
  });

  it('offers to try again only after a failure', () => {
    const { retry } = draw({ query: 'ведьм', isOpen: true, hasFailed: true });
    const button = document.querySelector<HTMLButtonElement>('.senkutools-modal-search__retry');
    expect([button?.textContent, button?.hidden]).toEqual(['Повторить', false]);
    expect(input()?.getAttribute('aria-invalid')).toBe('true');
    button?.click();
    expect(retry).toHaveBeenCalledOnce();
    draw({ query: 'ведьм', isOpen: true });
    expect(button?.hidden).toBe(true);
    expect(input()?.hasAttribute('aria-invalid')).toBe(false);
  });

  it('is taken out with removeSearchControl and drawn again by the next sync', () => {
    draw({ query: 'ведьм', isOpen: true });
    removeSearchControl(toolbar());
    expect(wrapper()).toBeNull();
    draw();
    expect(wrapper()).not.toBeNull();
    expect(input()?.value).toBe('');
  });
});
