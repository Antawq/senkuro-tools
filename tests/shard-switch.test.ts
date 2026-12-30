import { beforeEach, describe, expect, it } from 'vitest';

import type { ShardView } from '../utils/shared/list-filters';
import { canListShards, removeShardSwitch, syncShardSwitch } from '../utils/trades/shard-switch';

const row = (kind: 'card' | 'shard') => `<div class="card-collect-preview${kind === 'shard' ? ' card-collect-preview--shard' : ''}"></div>`;

const HINTS = {
  merge: ' Выбери 3 одинаковые карты для объединения в 1 анимированную',
  upgrade: ' Выбери 3 одинаковые карты для переплавки в 1 карту рангом выше',
  split: ' Выбери 1 карту для раскола на 2 карты рангом ниже',
  trade: ' Выбери до 50 карт, которые готов отдать взамен',
};

const headerHtml = (title: string, hint: string) =>
  `<header class="modal-trade__header"><div class="modal-trade__header-headline"><div class="caption">${title}</div><div class="modal-trade__header-hint">${hint}</div></div></header>`;

const windowHtml = (rows: string, heading = '') => `
  <div class="modal-content modal-content--trade">
    ${heading}
    <div class="modal-trade__body scrollbar">
      <div class="modal-trade__header-form"><button>sort</button></div>
      <div class="modal-trade__body-result">${rows}</div>
    </div>
  </div>`;

const picker = () => document.querySelector('.modal-trade__body') as HTMLElement;
const results = () => document.querySelector('.modal-trade__body-result') as HTMLElement;
const shardSwitch = () => document.querySelector('.senkutools-shard-switch');
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('.senkutools-shard-switch__button')];
const pressed = () => buttons().find((button) => button.getAttribute('aria-pressed') === 'true')?.textContent;

const chosen: ShardView[] = [];
const sync = (view: ShardView = 'all') => syncShardSwitch(picker(), view, (next) => void chosen.push(next));

beforeEach(() => {
  chosen.length = 0;
  document.body.innerHTML = windowHtml(row('card'));
});

describe('the shard switch', () => {
  it('stands right before the list, once, and shows the view that is on', () => {
    sync();
    sync('shards');
    expect(document.querySelectorAll('.senkutools-shard-switch')).toHaveLength(1);
    expect(results().previousElementSibling).toBe(shardSwitch());
    expect(buttons().map((button) => button.textContent)).toEqual(['Все', 'Карты', 'Осколки']);
    expect(pressed()).toBe('Осколки');
  });

  it('says what was chosen and leaves the view to whoever keeps it', () => {
    sync();
    for (const button of buttons()) button.click();
    expect(chosen).toEqual(['all', 'cards', 'shards']);
    expect(pressed()).toBe('Все');
  });

  it('goes back before a list the site draws anew, and goes with the list', () => {
    sync('cards');
    results().remove();
    picker().insertAdjacentHTML('beforeend', `<div class="modal-trade__body-result">${row('card')}</div>`);
    sync('cards');
    expect(results().previousElementSibling).toBe(shardSwitch());
    results().remove();
    sync('cards');
    expect(shardSwitch()).toBeNull();
  });

  it('can be taken away, whether it is there or not', () => {
    sync();
    removeShardSwitch(picker());
    removeShardSwitch(picker());
    expect(shardSwitch()).toBeNull();
  });
});

describe('the windows that can list shards', () => {
  const canList = (rows: string, heading = '') => {
    document.body.innerHTML = windowHtml(rows, heading);
    return canListShards(document.querySelector('.modal-content--trade') as Element);
  };

  it.each([HINTS.merge, HINTS.trade])('are told by their header, with no shard loaded yet: %s', (hint) => {
    expect(canList(row('card'), headerHtml('Твои карточки', hint))).toBe(true);
  });

  it.each([
    ['Твои карточки', HINTS.upgrade],
    ['Твои карточки', HINTS.split],
    ['Выбор карт из общего каталога', HINTS.trade],
  ])('are not the ones whose list never holds them: %s, %s', (title, hint) => {
    expect(canList(row('card'), headerHtml(title, hint))).toBe(false);
  });

  it('are not known while the header has no text yet', () => {
    expect(canList(row('card'), '<header class="modal-trade__header"></header>')).toBe(false);
  });

  it('are also any others that show one', () => {
    expect(canList(row('card') + row('shard'), headerHtml('Твои карточки', HINTS.split))).toBe(true);
    expect(canList('')).toBe(false);
  });
});
