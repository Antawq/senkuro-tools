import { beforeEach, describe, expect, it, vi } from 'vitest';

import { watchEarlyCards } from '../utils/badges/early-cards';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const addCard = (slug: string) => {
  const row = document.createElement('div');
  row.innerHTML = `<a class="card-collect" href="/cards/${slug}"></a>`;
  document.body.append(row);
};

const slugsOf = (paint: ReturnType<typeof vi.fn<(cards: HTMLAnchorElement[]) => void>>) =>
  paint.mock.calls.map(([cards]) => cards.map((card) => card.getAttribute('href')?.split('/').pop()));

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('watchEarlyCards', () => {
  it('gives the cards that are there already and then each batch the page is still reading in', async () => {
    addCard('first');
    const paint = vi.fn<(cards: HTMLAnchorElement[]) => void>();
    const stop = watchEarlyCards(document, paint);
    expect(slugsOf(paint)).toEqual([['first']]);
    addCard('second');
    addCard('third');
    await settle();
    expect(slugsOf(paint)).toEqual([['first'], ['second', 'third']]);
    stop();
  });

  it('stays quiet while nothing with a card arrives', async () => {
    const paint = vi.fn<(cards: HTMLAnchorElement[]) => void>();
    const stop = watchEarlyCards(document, paint);
    document.body.append(document.createElement('p'));
    await settle();
    expect(paint).not.toHaveBeenCalled();
    stop();
  });

  it('gives nothing more once it is stopped', async () => {
    const paint = vi.fn<(cards: HTMLAnchorElement[]) => void>();
    watchEarlyCards(document, paint)();
    addCard('late');
    await settle();
    expect(paint).not.toHaveBeenCalled();
  });
});
