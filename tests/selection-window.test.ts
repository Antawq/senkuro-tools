import type { Window as HappyWindow } from 'happy-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createSelection, type Selection } from '../utils/selection/selection';
import { APP_MOUNTED_ATTRIBUTE } from '../utils/shared/app-mounted';
import { keptRowsSignal } from '../utils/shared/selection-signal';
import { DEFAULT_SETTINGS } from '../utils/shared/settings';
import { databaseOf } from './helpers/database';
import { createSelectionHost } from './helpers/selection-host';

const database = databaseOf({ 'alpha-f': { price: 1, name: 'Альфа', rank: 'F' }, 'beta-f': { price: 2.5, name: 'Бета', rank: 'F' } });
const inputs = { database, names: null, packs: null, settings: { ...DEFAULT_SETTINGS, commission: false } };

const DESKTOP_WIDTH_PX = 1280;
const PHONE_WIDTH_PX = 390;

const setWidth = (widthPx: number) => (window as unknown as HappyWindow).happyDOM.setViewport({ width: widthPx, height: 800 });

const rowHtml = (slug: string, { isShard = false, tag = '' } = {}) => `
  <div class="card-collect-preview user-card${isShard ? ' card-collect-preview--shard' : ''}" data-index="0">
    <div class="card-collect-preview__status">${tag}</div>
    <div class="card-collect-preview__front"><svg><clipPath id="clip-${slug}"></clipPath><g clip-path="url(#clip-${slug})"></g></svg><a class="card-collect" href="/cards/${slug}"><img class="card-collect__img" alt="${slug}"></a></div>
    <div class="card-collect-preview__back"><a class="card-collect" href="/cards/${slug}"></a></div>
  </div>`;

const openPage = (...rows: string[]) => {
  document.body.innerHTML = `
    <div class="client-body"><section><div class="user-cards-grid">${rows.join('')}</div></section>
    <aside class="client-body__aside"><article>История действий</article></aside></div>`;
  for (const row of gridRows()) row.addEventListener('click', () => row.classList.toggle('user-card--selected'));
};

const gridRows = () => [...document.querySelectorAll<HTMLElement>('.user-cards-grid > .user-card')];
const rowOf = (slug: string) => gridRows().find((row) => row.querySelector(`a[href="/cards/${slug}"]`));
const selectionWindow = () => document.querySelector<HTMLElement>('.senkutools-selection-window');
const windowCards = () => [...document.querySelectorAll<HTMLElement>('.senkutools-selection-window__cards > *')];
const windowSlugs = () => windowCards().map((card) => card.querySelector('a')?.getAttribute('href')?.split('/').pop());
const toggle = (...slugs: string[]) => slugs.forEach((slug) => rowOf(slug)?.click());

let selection: Selection;
const sync = () => selection.sync(inputs);

beforeEach(() => {
  setWidth(DESKTOP_WIDTH_PX);
  document.documentElement.setAttribute(APP_MOUNTED_ATTRIBUTE, '');
  selection = createSelection(document, createSelectionHost({ wait: () => Promise.resolve(null) }));
});

afterEach(() => {
  selection.dispose();
  setWidth(DESKTOP_WIDTH_PX);
});

describe('the window of the selected cards', () => {
  it('opens first in the right column with the first selected card, says how many and what they are worth, and closes with the last', () => {
    openPage(rowHtml('alpha-f'), rowHtml('beta-f'));
    sync();
    expect(selectionWindow()).toBeNull();
    toggle('alpha-f', 'beta-f');
    sync();
    expect(document.querySelector('.client-body__aside')?.firstElementChild).toBe(selectionWindow());
    expect(selectionWindow()?.querySelector('h4')?.textContent).toBe('Выбрано: 2');
    expect(selectionWindow()?.textContent).toContain('3.5F');
    toggle('alpha-f', 'beta-f');
    sync();
    expect(selectionWindow()).toBeNull();
  });

  it('shows the cards in the order they were selected in, whatever the grid shows, and hands that order out', () => {
    openPage(rowHtml('alpha-f'), rowHtml('beta-f'), rowHtml('gamma-f'));
    toggle('gamma-f');
    sync();
    toggle('alpha-f');
    sync();
    expect(windowSlugs()).toEqual(['gamma-f', 'alpha-f']);
    const gridElement = document.querySelector('.user-cards-grid') as Element;
    gridElement.append(rowOf('gamma-f') as Element);
    sync();
    expect(windowSlugs()).toEqual(['gamma-f', 'alpha-f']);
    expect(selection.readCards().map(({ slug }) => slug)).toEqual(['gamma-f', 'alpha-f']);
  });

  it('puts a card that was taken off and selected again last', () => {
    openPage(rowHtml('alpha-f'), rowHtml('beta-f'));
    toggle('alpha-f');
    sync();
    toggle('beta-f');
    sync();
    toggle('alpha-f');
    sync();
    toggle('alpha-f');
    sync();
    expect(windowSlugs()).toEqual(['beta-f', 'alpha-f']);
  });

  it('draws copies: the row of the site stays in its grid, and a copy has no back, no mark and no id of the row', () => {
    openPage(rowHtml('alpha-f'));
    toggle('alpha-f');
    sync();
    const [card] = windowCards();
    expect(rowOf('alpha-f')?.isConnected).toBe(true);
    expect(card?.classList.contains('user-card--selected')).toBe(false);
    expect(card?.querySelector('.card-collect-preview__back')).toBeNull();
    const clip = card?.querySelector('clipPath')?.id;
    expect(clip).not.toBe('clip-alpha-f');
    expect(card?.querySelector('g')?.getAttribute('clip-path')).toBe(`url(#${clip})`);
  });

  it('keeps the copy it has and draws it anew when the row changes', () => {
    openPage(rowHtml('alpha-f', { tag: '<span class="tag">2 карты</span>' }));
    toggle('alpha-f');
    sync();
    const [first] = windowCards();
    sync();
    expect(windowCards()[0]).toBe(first);
    const tag = rowOf('alpha-f')?.querySelector('.tag');
    if (tag) tag.textContent = '3 карты';
    sync();
    expect(windowCards()).toHaveLength(1);
    expect(windowCards()[0]?.textContent).toContain('3 карты');
  });

  it('tells a card from its shard', () => {
    openPage(rowHtml('alpha-f'), rowHtml('alpha-f', { isShard: true }));
    gridRows().forEach((row) => row.click());
    sync();
    expect(windowCards()).toHaveLength(2);
    expect(selection.readCards()).toEqual([
      { slug: 'alpha-f', quantity: 1, shard: false },
      { slug: 'alpha-f', quantity: 1, shard: true },
    ]);
  });

  it('offers the found cards in words, with how many are left', () => {
    let found: string[] | null = null;
    selection.dispose();
    selection = createSelection(document, createSelectionHost({ readFoundKeys: () => found }));
    openPage(rowHtml('alpha-f'), rowHtml('beta-f'), rowHtml('gamma-f'));
    toggle('alpha-f');
    sync();
    const button = () => document.querySelector<HTMLButtonElement>('.senkutools-selection-window > .senkutools-selection-found');
    expect(button()?.hidden).toBe(true);
    found = ['alpha-f:0', 'beta-f:0', 'gamma-f:0'];
    sync();
    expect([button()?.hidden, button()?.textContent]).toEqual([false, 'Выделить найденные: 2']);
    button()?.click();
    sync();
    expect(windowSlugs()).toEqual(['alpha-f', 'beta-f', 'gamma-f']);
    expect(button()?.hidden).toBe(true);
  });

  it('takes a card off when it is pressed, a card that is out of sight in the grid too, and never follows its link', () => {
    openPage(rowHtml('found-f'), rowHtml('alpha-f'));
    toggle('alpha-f');
    selection.handleKeptRows(new CustomEvent(keptRowsSignal.name, { detail: keptRowsSignal.encode({ count: 1 }) }));
    sync();
    const link = windowCards()[0]?.querySelector('a');
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    link?.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(document.querySelectorAll('.user-card--selected')).toHaveLength(0);
    sync();
    expect(selectionWindow()).toBeNull();
  });

  it('goes back into a column the site draws anew', () => {
    openPage(rowHtml('alpha-f'));
    toggle('alpha-f');
    sync();
    const column = document.querySelector('.client-body__aside') as Element;
    column.replaceWith(column.cloneNode(false));
    sync();
    expect(document.querySelectorAll('.senkutools-selection-window')).toHaveLength(1);
    expect(windowSlugs()).toEqual(['alpha-f']);
  });
});

describe('a narrow page', () => {
  it('gets the bar and no window, and the window comes with the width', () => {
    setWidth(PHONE_WIDTH_PX);
    openPage(rowHtml('alpha-f'));
    toggle('alpha-f');
    sync();
    expect(selectionWindow()).toBeNull();
    expect(document.querySelector('.senkutools-selection')).not.toBeNull();
    setWidth(DESKTOP_WIDTH_PX);
    sync();
    expect(selectionWindow()).not.toBeNull();
    expect(document.querySelector('.senkutools-selection')).toBeNull();
  });
});
