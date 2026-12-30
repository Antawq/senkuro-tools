import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LockView } from '../utils/shared/list-filters';
import { lockIcon } from '../utils/shared/svg';
import { LOCK_LABELS, LOCK_TITLES, removeLockControl, syncLockControl } from '../utils/trades/lock-filter';

const toolbarHtml = (extra = '') =>
  `<div class="modal-trade__header-form"><button id="sort">По дате получения</button><button id="direction">Сначала</button>${extra}</div>`;

const toolbar = () => document.querySelector('.modal-trade__header-form') as HTMLElement;
const wrapper = () => document.querySelector<HTMLElement>('.senkutools-lock-filter');
const trigger = () => document.querySelector<HTMLButtonElement>('.senkutools-lock-filter__trigger');
const panel = () => document.querySelector<HTMLElement>('.senkutools-lock-filter__panel');
const optionLabels = () => [...document.querySelectorAll<HTMLElement>('.senkutools-lock-filter__panel label.radio')];
const keydown = (target: Element | undefined, key: string) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target?.dispatchEvent(event);
  return event;
};
const radios = () => [...document.querySelectorAll<HTMLInputElement>('.senkutools-lock-filter__panel input[type="radio"]')];

const draw = (view: LockView = 'all') => {
  const picked: LockView[] = [];
  const select = vi.fn((next: LockView) => void picked.push(next));
  syncLockControl(toolbar(), view, select);
  return { picked, select, redraw: (next: LockView) => syncLockControl(toolbar(), next, select) };
};

const choose = (view: LockView) => {
  const radio = radios().find((candidate) => candidate.value === view);
  if (radio) radio.checked = true;
  radio?.dispatchEvent(new Event('change', { bubbles: true }));
};

beforeEach(() => {
  document.body.innerHTML = toolbarHtml();
});

describe('the lock control', () => {
  it('stands last in the toolbar, an icon button made of the site classes with the one lock icon and no text', () => {
    draw();
    expect(toolbar().lastElementChild).toBe(wrapper());
    expect(trigger()?.className).toBe('button button--secondary button--icon button-size--md senkutools-lock-filter__trigger');
    expect(trigger()?.type).toBe('button');
    expect(trigger()?.textContent).toBe('');
    expect(trigger()?.querySelectorAll('svg')).toHaveLength(1);
    expect(trigger()?.querySelector('path')?.getAttribute('d')).toBe(lockIcon(20).querySelector('path')?.getAttribute('d'));
    expect(trigger()?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('stands before the search control and the refresh button, whichever of them was drawn first', () => {
    document.body.innerHTML = toolbarHtml('<button class="button senkutools-modal-refresh"></button><div class="senkutools-modal-search"></div>');
    draw();
    expect(wrapper()?.nextElementSibling?.classList.contains('senkutools-modal-refresh')).toBe(true);
    removeLockControl(toolbar());
    document.body.innerHTML = toolbarHtml('<div class="senkutools-modal-search"></div><button class="button senkutools-modal-refresh"></button>');
    draw();
    expect(wrapper()?.nextElementSibling?.classList.contains('senkutools-modal-search')).toBe(true);
  });

  it('lists the three views under the caption of the lock, with the first one checked', () => {
    draw();
    expect(panel()?.hidden).toBe(true);
    expect(panel()?.querySelector('.dropdown-menu__caption')?.textContent).toBe('Замок');
    expect([...(panel()?.querySelectorAll('label.radio.radio-size--md.radio--list') ?? [])].map((label) => label.textContent)).toEqual([
      'Все карты',
      'Без замка',
      'С замком',
    ]);
    expect(radios().map((radio) => radio.checked)).toEqual([true, false, false]);
    expect(radios().every((radio) => radio.name === radios()[0]?.name)).toBe(true);
  });

  it('carries the dot of the site and a title that names the view while a view other than all is on', () => {
    const { redraw } = draw();
    expect(trigger()?.classList.contains('button--chip')).toBe(false);
    expect(trigger()?.title).toBe(LOCK_TITLES.all);
    redraw('locked');
    expect(trigger()?.classList.contains('button--chip')).toBe(true);
    expect(trigger()?.title).toBe(LOCK_TITLES.locked);
    expect(trigger()?.getAttribute('aria-label')).toBe(LOCK_TITLES.locked);
    expect(radios().map((radio) => radio.checked)).toEqual([false, false, true]);
    redraw('all');
    expect(trigger()?.classList.contains('button--chip')).toBe(false);
  });

  it('opens and closes the panel on the trigger, with aria-expanded, and puts the focus on the checked view', () => {
    draw('unlocked');
    trigger()?.click();
    expect(panel()?.hidden).toBe(false);
    expect(trigger()?.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(optionLabels()[1]);
    trigger()?.click();
    expect(panel()?.hidden).toBe(true);
    expect(trigger()?.getAttribute('aria-expanded')).toBe('false');
  });

  it('reports a chosen view once, closes the panel and gives the focus back to the trigger', () => {
    const { picked } = draw();
    trigger()?.click();
    choose('locked');
    expect(picked).toEqual(['locked']);
    expect(panel()?.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger());
  });

  it('closes the panel on Escape and keeps that key from the window of the site, which closes on it', () => {
    draw();
    const reached = vi.fn();
    document.body.addEventListener('keydown', reached);
    trigger()?.click();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    radios()[0]?.dispatchEvent(event);
    expect(panel()?.hidden).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(reached).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger());
  });

  it('closes the panel on Escape pressed on the trigger while it is open, and lets Escape through while it is closed', () => {
    draw();
    const reached = vi.fn();
    document.body.addEventListener('keydown', reached);
    trigger()?.click();
    const opened = keydown(trigger() ?? undefined, 'Escape');
    expect(panel()?.hidden).toBe(true);
    expect(opened.defaultPrevented).toBe(true);
    expect(reached).not.toHaveBeenCalled();
    const closed = keydown(trigger() ?? undefined, 'Escape');
    expect(closed.defaultPrevented).toBe(false);
    expect(reached).toHaveBeenCalledOnce();
  });

  it('lets another key reach the window of the site', () => {
    draw();
    const reached = vi.fn();
    document.body.addEventListener('keydown', reached);
    trigger()?.click();
    const event = keydown(optionLabels()[0], 'a');
    expect(event.defaultPrevented).toBe(false);
    expect(panel()?.hidden).toBe(false);
    expect(reached).toHaveBeenCalledOnce();
  });

  it('makes each option reachable by keyboard, though the site hides the radio itself, and says which one is checked', () => {
    draw('locked');
    expect(panel()?.querySelector('[role="radiogroup"]')?.getAttribute('aria-label')).toBe('Замок');
    expect(optionLabels().map((label) => [label.getAttribute('role'), label.tabIndex, label.getAttribute('aria-checked')])).toEqual([
      ['radio', 0, 'false'],
      ['radio', 0, 'false'],
      ['radio', 0, 'true'],
    ]);
  });

  it.each(['Enter', ' '])('chooses the focused option on %j and keeps that key from the window of the site', (key) => {
    const { picked } = draw();
    const reached = vi.fn();
    document.body.addEventListener('keydown', reached);
    trigger()?.click();
    const event = keydown(optionLabels()[2], key);
    expect(picked).toEqual(['locked']);
    expect(event.defaultPrevented).toBe(true);
    expect(reached).not.toHaveBeenCalled();
    expect(panel()?.hidden).toBe(true);
  });

  it('moves the focus to the next or previous option on the arrows, round the ends', () => {
    draw();
    trigger()?.click();
    keydown(optionLabels()[0], 'ArrowDown');
    expect(document.activeElement).toBe(optionLabels()[1]);
    keydown(optionLabels()[1], 'ArrowUp');
    expect(document.activeElement).toBe(optionLabels()[0]);
    keydown(optionLabels()[0], 'ArrowUp');
    expect(document.activeElement).toBe(optionLabels()[2]);
    keydown(optionLabels()[2], 'ArrowDown');
    expect(document.activeElement).toBe(optionLabels()[0]);
  });

  it('ignores keys on the options while the panel is closed', () => {
    const { picked } = draw();
    const event = keydown(optionLabels()[2], 'Enter');
    expect(picked).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
  });

  it('gives each control its own radio group, so two windows never share a choice', () => {
    const { select } = draw();
    const firstName = radios()[0]?.name;
    document.body.insertAdjacentHTML('beforeend', toolbarHtml());
    const second = document.querySelectorAll<HTMLElement>('.modal-trade__header-form')[1] as HTMLElement;
    syncLockControl(second, 'all', select);
    expect(second.querySelector<HTMLInputElement>('input[type="radio"]')?.name).not.toBe(firstName);
  });

  it('draws once however often it syncs and adds nothing to a toolbar it already stands in', () => {
    draw();
    const records: MutationRecord[] = [];
    const observer = new MutationObserver((mutations) => records.push(...mutations));
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    draw('locked');
    draw('locked');
    expect(document.querySelectorAll('.senkutools-lock-filter')).toHaveLength(1);
    expect(observer.takeRecords()).toEqual([]);
    observer.disconnect();
  });

  it('is taken out with removeLockControl and drawn again, from a fresh start, by the next sync', () => {
    draw('locked');
    removeLockControl(toolbar());
    expect(wrapper()).toBeNull();
    draw('all');
    expect(radios().map((radio) => radio.checked)).toEqual([true, false, false]);
  });
});

describe('the interface strings of the lock filter', () => {
  it('keeps the labels', () => {
    expect(LOCK_LABELS).toEqual({ all: 'Все карты', unlocked: 'Без замка', locked: 'С замком' });
  });
});
