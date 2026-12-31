import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRowPress, type RowPress } from '../utils/selection/row-press';
import { installSiteSelection, selectedSlugs, type SiteSelection } from './helpers/site-selection';

const rowHtml = (slug: string) => `<div class="card-collect-preview user-card"><a class="card-collect" href="/cards/${slug}"></a></div>`;

const openPage = (...slugs: string[]) => {
  document.body.innerHTML = `<section><div class="user-cards-grid">${slugs.map(rowHtml).join('')}</div></section>`;
};

const row = (index: number) => document.querySelectorAll('.user-cards-grid > .user-card')[index] as HTMLElement;
const isWaiting = (index: number) => row(index).hasAttribute('data-senkutools-picked');

const byHand = (event: Event): Event => {
  Object.defineProperty(event, 'isTrusted', { value: true });
  return event;
};

let press: RowPress;
let site: SiteSelection;

beforeEach(() => {
  vi.useFakeTimers();
  openPage('a', 'b', 'c');
  site = installSiteSelection();
  press = createRowPress(document, (run, delayMs) => void setTimeout(run, delayMs));
});

afterEach(() => {
  site.remove();
  vi.useRealTimers();
});

describe('pressing the cards of the site', () => {
  it('starts a selection the way the site does it, with a long press, and never opens the card', () => {
    press.toggle([row(0)]);
    expect(selectedSlugs()).toEqual([]);
    expect(isWaiting(0)).toBe(true);
    vi.runAllTimers();
    expect(selectedSlugs()).toEqual(['a']);
    expect(isWaiting(0)).toBe(false);
    expect(site.opened).toEqual([]);
  });

  it('selects the rest of the cards right after the first', () => {
    press.toggle([row(0), row(1), row(2)]);
    expect([0, 1, 2].map(isWaiting)).toEqual([true, true, true]);
    vi.runAllTimers();
    expect(selectedSlugs()).toEqual(['a', 'b', 'c']);
    expect(site.opened).toEqual([]);
  });

  it('needs no long press once something is selected', () => {
    row(1).classList.add('user-card--selected');
    site.select('b');
    press.toggle([row(0), row(1)]);
    vi.runAllTimers();
    expect(selectedSlugs()).toEqual(['a']);
  });

  it('counts the presses made while it starts: a second one on the same card takes it off', () => {
    press.toggle([row(0)]);
    press.toggle([row(1)]);
    press.toggle([row(2)]);
    press.toggle([row(2)]);
    expect([0, 1, 2].map(isWaiting)).toEqual([true, true, false]);
    press.toggle([row(0)]);
    expect(isWaiting(0)).toBe(false);
    vi.runAllTimers();
    expect(selectedSlugs()).toEqual(['b']);
  });

  it('is not disturbed by the pointer that moves on, and leaves the pointer alone afterwards', () => {
    const moves = vi.fn<() => void>();
    document.body.addEventListener('pointermove', moves);
    press.toggle([row(0)]);
    row(0).dispatchEvent(byHand(new PointerEvent('pointermove', { bubbles: true, clientX: 300 })));
    row(0).dispatchEvent(byHand(new PointerEvent('pointerup', { bubbles: true })));
    vi.runAllTimers();
    expect(moves).not.toHaveBeenCalled();
    expect(selectedSlugs()).toEqual(['a']);
    row(0).dispatchEvent(byHand(new PointerEvent('pointermove', { bubbles: true })));
    expect(moves).toHaveBeenCalledTimes(1);
    document.body.removeEventListener('pointermove', moves);
  });

  it('lets the pointer go in time even when the extension stops halfway', () => {
    const moves = vi.fn<() => void>();
    document.body.addEventListener('pointermove', moves);
    createRowPress(document, () => undefined).toggle([row(0)]);
    vi.advanceTimersByTime(400);
    row(0).dispatchEvent(byHand(new PointerEvent('pointermove', { bubbles: true })));
    expect(moves).toHaveBeenCalledTimes(1);
    document.body.removeEventListener('pointermove', moves);
  });

  it('says whether it is starting', () => {
    expect(press.isStarting()).toBe(false);
    press.toggle([row(0)]);
    expect(press.isStarting()).toBe(true);
    vi.runAllTimers();
    expect(press.isStarting()).toBe(false);
  });

  it('gives up instead of opening cards when the site no longer selects by a long press', () => {
    row(0).addEventListener('pointerdown', (event) => event.stopPropagation());
    press.toggle([row(0), row(1)]);
    vi.runAllTimers();
    expect(selectedSlugs()).toEqual([]);
    expect(site.opened).toEqual([]);
    expect(isWaiting(1)).toBe(false);
  });

  it('presses nothing for no cards', () => {
    press.toggle([]);
    expect(press.isStarting()).toBe(false);
  });
});
