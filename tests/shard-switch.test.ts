import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installIntersectionObservers } from './helpers/intersection-observer';
import { createShardSwitches, updateShardSwitches } from '../utils/trades/shard-switch';

const stylesheet = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../assets/shard-switch.css'), 'utf8');

const row = (kind: 'card' | 'shard') => `<div class="card-collect-preview${kind === 'shard' ? ' card-collect-preview--shard' : ''}" data-kind="${kind}"></div>`;

const HINTS = {
  merge: ' Выбери 3 одинаковые карты для объединения в 1 анимированную',
  upgrade: ' Выбери 3 одинаковые карты для переплавки в 1 карту рангом выше',
  split: ' Выбери 1 карту для раскола на 2 карты рангом ниже',
  trade: ' Выбери до 50 карт, которые готов отдать взамен',
};

const header = (title: string, hint: string) =>
  `<header class="modal-trade__header"><div class="modal-trade__header-headline"><div class="caption">${title}</div><div class="modal-trade__header-hint">${hint}</div></div></header>`;

const tradeModal = (rows: string, hasMorePages = true, heading = '') => `
  <div class="modal-content modal-content--trade">
    ${heading}
    <div class="modal-trade__body scrollbar">
      <div class="modal-trade__header-form"><button>sort</button></div>
      <div class="modal-trade__body-result">${rows}${hasMorePages ? '<div class="sentinel"></div>' : ''}</div>
    </div>
  </div>`;

const picker = () => document.querySelector('.modal-trade__body') as HTMLElement;
const switchOf = () => document.querySelector('.senkutools-shard-switch');
const noteOf = () => document.querySelector('.senkutools-shard-switch__empty');
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('.senkutools-shard-switch__button')];
const press = (label: string) =>
  buttons()
    .find((button) => button.textContent === label)
    ?.click();
const pressed = () => buttons().find((button) => button.getAttribute('aria-pressed') === 'true')?.textContent;
const displayOf = (kind: 'card' | 'shard') => getComputedStyle(document.querySelector(`[data-kind="${kind}"]`) as Element).display;

beforeEach(() => {
  document.head.innerHTML = `<style>${stylesheet}</style>`;
  document.body.innerHTML = '';
});

describe('updateShardSwitches', () => {
  it('adds no switch to a list without shard rows, as in the upgrade and split windows and the catalog', () => {
    document.body.innerHTML = tradeModal(row('card') + row('card'));
    updateShardSwitches();
    expect(switchOf()).toBeNull();
  });

  it('puts a switch right before the list once a shard row is there, with the whole list shown first', () => {
    document.body.innerHTML = tradeModal(row('card') + row('shard'));
    updateShardSwitches();
    expect(switchOf()).not.toBeNull();
    expect(document.querySelector('.modal-trade__body-result')?.previousElementSibling).toBe(switchOf());
    expect(buttons().map((button) => button.textContent)).toEqual(['Все', 'Карты', 'Осколки']);
    expect(pressed()).toBe('Все');
    expect(picker().hasAttribute('data-senkutools-shard-view')).toBe(false);
  });

  it('adds the switch once however often it runs', () => {
    document.body.innerHTML = tradeModal(row('shard'));
    updateShardSwitches();
    updateShardSwitches();
    expect(document.querySelectorAll('.senkutools-shard-switch')).toHaveLength(1);
  });

  it('shows only cards or only shards on a click, and the whole list again on Все', () => {
    document.body.innerHTML = tradeModal(row('card') + row('shard'));
    updateShardSwitches();
    press('Осколки');
    expect(picker().getAttribute('data-senkutools-shard-view')).toBe('shards');
    expect(pressed()).toBe('Осколки');
    expect(displayOf('card')).toBe('none');
    expect(displayOf('shard')).not.toBe('none');
    press('Карты');
    expect(displayOf('shard')).toBe('none');
    expect(displayOf('card')).not.toBe('none');
    press('Все');
    expect(picker().hasAttribute('data-senkutools-shard-view')).toBe(false);
    expect(displayOf('card')).not.toBe('none');
    expect(displayOf('shard')).not.toBe('none');
  });

  it('never hides the element the site watches to load the next page', () => {
    document.body.innerHTML = tradeModal(row('card') + row('shard'));
    updateShardSwitches();
    for (const label of ['Осколки', 'Карты']) {
      press(label);
      expect(getComputedStyle(document.querySelector('.sentinel') as Element).display).not.toBe('none');
    }
  });

  it('keeps the choice and puts the switch back before a list the site draws anew', () => {
    document.body.innerHTML = tradeModal(row('card') + row('shard'));
    updateShardSwitches();
    press('Осколки');
    document.querySelector('.modal-trade__body-result')?.remove();
    picker().insertAdjacentHTML('beforeend', `<div class="modal-trade__body-result">${row('shard')}${row('card')}</div>`);
    updateShardSwitches();
    expect(document.querySelector('.modal-trade__body-result')?.previousElementSibling).toBe(switchOf());
    expect(pressed()).toBe('Осколки');
    expect(picker().getAttribute('data-senkutools-shard-view')).toBe('shards');
  });

  it('drops the switch and the choice when the list has no shard rows any more', () => {
    document.body.innerHTML = tradeModal(row('shard'));
    updateShardSwitches();
    press('Карты');
    document.querySelector('.modal-trade__body-result')?.remove();
    picker().insertAdjacentHTML('beforeend', `<div class="modal-trade__body-result">${row('card')}</div>`);
    updateShardSwitches();
    expect(switchOf()).toBeNull();
    expect(picker().hasAttribute('data-senkutools-shard-view')).toBe(false);
    expect(displayOf('card')).not.toBe('none');
  });

  it('keeps a separate choice for each open window', () => {
    document.body.innerHTML = tradeModal(row('shard') + row('card')) + tradeModal(row('shard') + row('card'));
    updateShardSwitches();
    const [first, second] = [...document.querySelectorAll<HTMLElement>('.modal-trade__body')];
    first?.querySelectorAll<HTMLButtonElement>('.senkutools-shard-switch__button')[1]?.click();
    expect(first?.getAttribute('data-senkutools-shard-view')).toBe('cards');
    expect(second?.hasAttribute('data-senkutools-shard-view')).toBe(false);
  });

  it('says there are no cards when the whole list is shards and Карты is chosen', () => {
    document.body.innerHTML = tradeModal(row('shard') + row('shard'), false);
    updateShardSwitches();
    expect(noteOf()).toBeNull();
    press('Карты');
    expect(noteOf()?.textContent).toBe('Нет карт');
    expect(document.querySelector('.modal-trade__body-result')?.previousElementSibling).toBe(noteOf());
    expect(noteOf()?.previousElementSibling).toBe(switchOf());
    press('Осколки');
    expect(noteOf()).toBeNull();
  });

  it('says nothing about either kind when the list has no row at all, which the empty note of the price range covers', () => {
    document.body.innerHTML = tradeModal('', false, header('Твои карточки', HINTS.merge));
    updateShardSwitches();
    press('Карты');
    expect(noteOf()).toBeNull();
    press('Осколки');
    expect(noteOf()).toBeNull();
    expect(switchOf()).not.toBeNull();
  });

  it('says nothing about an empty view while the site can still load more rows', () => {
    document.body.innerHTML = tradeModal(row('shard') + row('shard'), true);
    updateShardSwitches();
    press('Карты');
    expect(noteOf()).toBeNull();
  });

  it('takes the note away when a card arrives, keeping the switch in front of the list', () => {
    document.body.innerHTML = tradeModal(row('shard'), false);
    updateShardSwitches();
    press('Карты');
    document.querySelector('.modal-trade__body-result')?.insertAdjacentHTML('beforeend', row('card'));
    updateShardSwitches();
    expect(noteOf()).toBeNull();
    expect(document.querySelector('.modal-trade__body-result')?.previousElementSibling).toBe(switchOf());
  });

  it('keeps the switch before the note and the note before a list the site draws anew', () => {
    document.body.innerHTML = tradeModal(row('shard'), false);
    updateShardSwitches();
    press('Карты');
    document.querySelector('.modal-trade__body-result')?.remove();
    picker().insertAdjacentHTML('beforeend', `<div class="modal-trade__body-result">${row('shard')}</div>`);
    updateShardSwitches();
    expect(document.querySelector('.modal-trade__body-result')?.previousElementSibling).toBe(noteOf());
    expect(noteOf()?.previousElementSibling).toBe(switchOf());
    expect(document.querySelectorAll('.senkutools-shard-switch__empty')).toHaveLength(1);
  });

  describe('paging of the site in a view that hides rows', () => {
    let observers: ReturnType<typeof installIntersectionObservers>;
    const sentinel = () => document.querySelector('.sentinel') as HTMLElement;
    const isParked = () => sentinel().hasAttribute('data-senkutools-paging-parked');

    beforeEach(() => {
      observers = installIntersectionObservers();
    });

    afterEach(() => vi.unstubAllGlobals());

    it('moves the paging sentinel away once it is seen in view and back once it is seen gone, so the site sees it enter the view again', () => {
      document.body.innerHTML = tradeModal(row('card') + row('shard'));
      updateShardSwitches();
      expect(observers.observations).toHaveLength(0);
      press('Осколки');
      observers.report(true);
      expect(isParked()).toBe(true);
      observers.report(false);
      expect(isParked()).toBe(false);
    });

    it('leaves the sentinel alone while the whole list is shown', () => {
      document.body.innerHTML = tradeModal(row('card') + row('shard'));
      updateShardSwitches();
      press('Осколки');
      observers.report(true);
      observers.report(false);
      press('Все');
      expect(observers.observations).toHaveLength(1);
      expect(isParked()).toBe(false);
    });

    it('does it once for the rows it has, and again when more rows have arrived', () => {
      document.body.innerHTML = tradeModal(row('card') + row('shard'));
      updateShardSwitches();
      press('Осколки');
      observers.report(true);
      observers.report(false);
      updateShardSwitches();
      expect(observers.observations).toHaveLength(1);
      document.querySelector('.modal-trade__body-result')?.insertAdjacentHTML('afterbegin', row('shard'));
      updateShardSwitches();
      observers.report(true);
      expect(isParked()).toBe(true);
    });

    it('leaves a sentinel alone that is outside the paging margin of the site', () => {
      document.body.innerHTML = tradeModal(row('card') + row('shard'));
      updateShardSwitches();
      press('Осколки');
      observers.report(false);
      expect(isParked()).toBe(false);
    });

    it('has nothing to move when the list is complete', () => {
      document.body.innerHTML = tradeModal(row('card') + row('shard'), false);
      updateShardSwitches();
      expect(() => press('Осколки')).not.toThrow();
      expect(observers.observations).toHaveLength(0);
    });
  });

  describe('the windows the switch belongs to, decided by the window and not by the rows loaded so far', () => {
    it('is there from the start in the windows that list cards and shards together, with no shard row loaded yet', () => {
      for (const hint of [HINTS.merge, HINTS.trade]) {
        document.body.innerHTML = tradeModal(row('card') + row('card'), true, header('Твои карточки', hint));
        updateShardSwitches();
        expect(switchOf(), hint).not.toBeNull();
        expect(pressed()).toBe('Все');
      }
    });

    it('is not there in the windows whose list never holds shards', () => {
      for (const heading of [
        header('Твои карточки', HINTS.upgrade),
        header('Твои карточки', HINTS.split),
        header('Выбор карт из общего каталога', HINTS.trade),
      ]) {
        document.body.innerHTML = tradeModal(row('card') + row('card'), true, heading);
        updateShardSwitches();
        expect(switchOf()).toBeNull();
      }
    });

    it('shows a shard row it finds even in a window it does not know', () => {
      document.body.innerHTML = tradeModal(row('card') + row('shard'), true, header('Твои карточки', ' Новая подсказка'));
      updateShardSwitches();
      expect(switchOf()).not.toBeNull();
    });

    it('lets the choice be made before shards are loaded, and says so when the list is complete and has none', () => {
      document.body.innerHTML = tradeModal(row('card'), false, header('Твои карточки', HINTS.merge));
      updateShardSwitches();
      press('Осколки');
      expect(noteOf()?.textContent).toBe('Нет осколков');
      expect(picker().getAttribute('data-senkutools-shard-view')).toBe('shards');
    });

    it('is not added while the window has no header text yet', () => {
      document.body.innerHTML = tradeModal(row('card'), true, '<header class="modal-trade__header"></header>');
      updateShardSwitches();
      expect(switchOf()).toBeNull();
    });
  });

  it('leaves every page and window other than the trade window alone', () => {
    document.body.innerHTML = `<div class="modal-content modal-content--review"><div class="modal-trade__body"><div class="modal-trade__body-result">${row('shard')}</div></div></div>
      <div class="user-cards"><div class="modal-trade__body-result">${row('shard')}</div></div>`;
    updateShardSwitches();
    expect(switchOf()).toBeNull();
  });

  it('ignores a window with no list, as in the check step', () => {
    document.body.innerHTML =
      '<div class="modal-content modal-content--trade"><div class="modal-trade__body"><div class="modal-trade__swap"></div></div></div>';
    expect(() => updateShardSwitches()).not.toThrow();
    expect(switchOf()).toBeNull();
  });
});

describe('createShardSwitches', () => {
  it('restores a shard view through applyView and reports user choices to onSelect', () => {
    const selected: string[] = [];
    const switches = createShardSwitches((_, view) => void selected.push(view));
    document.body.innerHTML = tradeModal(row('card') + row('shard'));
    const toolbar = document.querySelector('.modal-trade__header-form') as Element;
    switches.applyView(toolbar, 'shards');
    expect(picker().getAttribute('data-senkutools-shard-view')).toBe('shards');
    expect(pressed()).toBe('Осколки');
    expect(selected).toEqual([]);
    press('Карты');
    expect(selected).toEqual(['cards']);
    const orphan = document.createElement('div');
    expect(() => switches.applyView(orphan, 'cards')).not.toThrow();
  });
});
