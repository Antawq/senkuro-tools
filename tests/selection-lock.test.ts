import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createSelection, type Selection } from '../utils/selection/selection';
import { APP_MOUNTED_ATTRIBUTE } from '../utils/shared/app-mounted';
import type { FrameWait } from '../utils/shared/frame-wait';
import { DEFAULT_SETTINGS } from '../utils/shared/settings';
import { databaseOf } from './helpers/database';
import { createSelectionHost } from './helpers/selection-host';

const inputs = { database: databaseOf({}), names: null, packs: null, settings: DEFAULT_SETTINGS };
const LOCK_ICON = '<span class="tag"><svg></svg></span>';
const QUIET_ATTRIBUTE = 'data-senkutools-quiet-menu';

const rowHtml = (slug: string, isLocked: boolean, isSelected = true) =>
  `<div class="card-collect-preview user-card${isSelected ? ' user-card--selected' : ''}"><div class="card-collect-preview__status">${isLocked ? LOCK_ICON : '<span class="tag"> 3 карты</span>'}</div><a class="card-collect" href="/cards/${slug}"></a></div>`;

const openPage = (rows: string[], { isOwn = true } = {}) => {
  document.body.innerHTML = `<div class="user-card__filters">${isOwn ? '<div class="v-popper"><button aria-label="more options"></button></div>' : ''}</div>
    <section><div class="user-cards-grid">${rows.join('')}</div></section>`;
};

const pressed: string[] = [];

const serveMenu = (...labels: string[]) => {
  const trigger = document.querySelector<HTMLButtonElement>('button[aria-label="more options"]');
  trigger?.addEventListener('click', () => {
    pressed.push('menu');
    const open = document.getElementById('user-actions');
    if (open) return open.remove();
    document.body.insertAdjacentHTML('beforeend', `<div id="user-actions">${labels.map((label) => `<button><span>${label}</span></button>`).join('')}</div>`);
    for (const item of document.querySelectorAll('#user-actions button')) {
      item.addEventListener('click', () => {
        pressed.push(item.textContent ?? '');
        document.getElementById('user-actions')?.remove();
      });
    }
  });
};

const lockButton = () =>
  [...document.querySelectorAll<HTMLButtonElement>('.senkutools-selection button:not([hidden])')].find((button) =>
    / обмен$/.test(button.getAttribute('aria-label') ?? '')
  );

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const wait: FrameWait = (look) => Promise.resolve(look() ?? null);

let selection: Selection;

beforeEach(() => {
  pressed.length = 0;
  document.documentElement.setAttribute(APP_MOUNTED_ATTRIBUTE, '');
  document.documentElement.removeAttribute(QUIET_ATTRIBUTE);
  selection = createSelection(document, createSelectionHost({ wait }));
});

afterEach(() => selection.dispose());

describe('the lock of the selected cards', () => {
  it('forbids trading while one of them can be traded, through the action of the site', async () => {
    openPage([rowHtml('a', false), rowHtml('b', true)]);
    serveMenu('Выделить всё', 'Запретить обмен', 'Разрешить обмен');
    selection.sync(inputs);
    expect(lockButton()?.getAttribute('aria-label')).toBe('Запретить обмен');
    lockButton()?.click();
    await settle();
    expect(pressed).toEqual(['menu', 'Запретить обмен']);
  });

  it('allows trading when all of them are locked', async () => {
    openPage([rowHtml('a', true), rowHtml('b', true), rowHtml('c', false, false)]);
    serveMenu('Разрешить обмен');
    selection.sync(inputs);
    expect(lockButton()?.getAttribute('aria-label')).toBe('Разрешить обмен');
    lockButton()?.click();
    await settle();
    expect(pressed).toEqual(['menu', 'Разрешить обмен']);
  });

  it('keeps the menu out of sight while it is used, and only then', async () => {
    openPage([rowHtml('a', false)]);
    serveMenu('Запретить обмен');
    selection.sync(inputs);
    const wasQuiet: boolean[] = [];
    document.querySelector('button[aria-label="more options"]')?.addEventListener('click', () => {
      wasQuiet.push(document.documentElement.hasAttribute(QUIET_ATTRIBUTE));
    });
    lockButton()?.click();
    await settle();
    expect(wasQuiet).toEqual([true]);
    expect(document.documentElement.hasAttribute(QUIET_ATTRIBUTE)).toBe(false);
  });

  it('leaves the menu open in sight when the site no longer has the action, so it can be found by hand', async () => {
    openPage([rowHtml('a', false)]);
    serveMenu('Закрыть для обмена');
    selection.sync(inputs);
    lockButton()?.click();
    await settle();
    expect(pressed).toEqual(['menu']);
    expect(document.getElementById('user-actions')).not.toBeNull();
    expect(document.documentElement.hasAttribute(QUIET_ATTRIBUTE)).toBe(false);
  });

  it('uses the menu that is open already', async () => {
    openPage([rowHtml('a', false)]);
    serveMenu('Запретить обмен');
    selection.sync(inputs);
    document.querySelector<HTMLButtonElement>('button[aria-label="more options"]')?.click();
    lockButton()?.click();
    await settle();
    expect(pressed).toEqual(['menu', 'Запретить обмен']);
  });

  it('is not offered for the cards of another person', () => {
    openPage([rowHtml('a', false)], { isOwn: false });
    selection.sync(inputs);
    expect(document.querySelector('.senkutools-selection')).not.toBeNull();
    expect(lockButton()).toBeUndefined();
  });
});
