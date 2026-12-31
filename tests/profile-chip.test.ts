import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

import { APP_MOUNTED_ATTRIBUTE } from '../utils/shared/app-mounted';
import { answerCollection, type CollectionRequest, type ServedCard } from './helpers/collection-server';

import { createProfileChip, findNicknamePlace, WIDGET_ID, type ProfileChip } from '../utils/profile/profile-chip';
import { databaseOf } from './helpers/database';

const db = databaseOf({
  'soran-f': { price: 1, name: 'Соран', rank: 'F' },
  'luffy-s': { price: 2, name: 'Луффи', rank: 'S' },
  'zoro-r': { price: 2, name: 'Зоро', rank: 'R' },
  'nami-a': { price: 1, name: 'Нами', rank: 'A' },
});

const plain = { commission: false, valueBySplit: false, valueBasis: 'bank' as const, excludeShards: false };

const header = `
  <div class="client-header">
    <header><h1 class="caption">phaivroh</h1></header>
  </div>`;

const store = (cards: [string, number, 0 | 1][], at = Date.now()) =>
  fakeBrowser.storage.local.set({ profileCollections: { phaivroh: { at, userId: 'u1', cards } } });

const storedCollections = async () =>
  (await fakeBrowser.storage.local.get('profileCollections')).profileCollections as Record<string, { cards: unknown; isOutdated?: boolean }> | undefined;

const reply = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200, headers: { 'content-type': 'application/json' } });

const bodyOf = (init?: RequestInit) => JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as CollectionRequest;

const cardsReply = (init: RequestInit | undefined, slugs: string[], pageSize?: number) => {
  const cards = slugs.map((slug): ServedCard => ({ slug, rank: slug.slice(-1).toUpperCase() }));
  return reply(answerCollection(bodyOf(init), cards, pageSize).data);
};

const operationOf = (init?: RequestInit) => bodyOf(init).operationName;

const hangsUntilAborted = (init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));

const widget = () => document.getElementById(WIDGET_ID);

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const until = async (done: () => boolean) => {
  for (let pass = 0; pass < 50 && !done(); pass++) await settle();
};

let chip: ProfileChip;

const draw = async (valuation = plain) => {
  chip.sync({ database: db, valuation });
  await settle();
  chip.sync({ database: db, valuation });
};

const openTrade = () => {
  const modal = document.createElement('div');
  modal.className = 'modal-content modal-content--trade';
  document.body.append(modal);
  return modal;
};

describe('the value chip', () => {
  let fetchMock: Mock<typeof fetch>;

  const asked = () => fetchMock.mock.calls.map(([, init]) => operationOf(init));
  const value = () => widget()?.querySelector('.senkuro-f-value')?.textContent;

  beforeEach(() => {
    fakeBrowser.reset();
    window.localStorage.clear();
    chip = createProfileChip();
    document.body.innerHTML = '';
    document.documentElement.setAttribute(APP_MOUNTED_ATTRIBUTE, '');
    fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(reply({ user: null })));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    chip.stop();
    chip.leave();
    document.documentElement.removeAttribute(APP_MOUNTED_ATTRIBUTE);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('findNicknamePlace', () => {
    it('finds header element containing h1 on Senkuro profile', () => {
      document.body.innerHTML = `
        <div class="client-panel__info">
          <div class="client-header">
            <header>
              <h1 class="caption caption-size-lg">phaivroh</h1>
            </header>
            <a href="/levels" class="lvl"><div class="lvl__tag">8</div></a>
          </div>
        </div>
      `;
      const target = findNicknamePlace();
      expect(target).not.toBeNull();
      expect(target?.container.tagName).toBe('HEADER');
    });

    it('falls back to h1 when .client-header is not present', () => {
      document.body.innerHTML = `
        <div class="client-panel__info">
          <h1 class="caption caption-size-lg">phaivroh</h1>
        </div>
      `;
      expect(findNicknamePlace()).not.toBeNull();
    });
  });

  describe('a value counted before', () => {
    const DAY_MS = 86_400_000;

    beforeEach(() => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
    });

    const isShownOld = () => widget()?.classList.contains('senkuro-old');

    it('is shown at once days later, without a request, and says when it was counted', async () => {
      await store([['luffy-s', 1, 0]], Date.now() - DAY_MS);
      await draw();
      expect(value()).toBe('486F');
      expect(isShownOld()).toBe(true);
      expect(widget()?.querySelector('button')?.title).toMatch(/^Посчитано вчера, \d{2}:\d{2}$/);
      expect(widget()?.querySelector('.senkuro-popover-meta')?.textContent).toContain('Посчитано вчера');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('is not marked old while it is fresh', async () => {
      await store([['luffy-s', 1, 0]]);
      await draw();
      expect(isShownOld()).toBe(false);
      expect(widget()?.querySelector('button')?.title).toBe('');
      expect(widget()?.querySelector('.senkuro-popover-meta')?.textContent).toContain('Посчитано сегодня');
    });

    it('stays in place and turns old when the lists of the profile are refreshed, here and in the store', async () => {
      await store([['luffy-s', 1, 0]]);
      await draw();
      await chip.outdate('phaivroh');
      expect(value()).toBe('486F');
      expect(isShownOld()).toBe(true);
      expect((await storedCollections())?.phaivroh?.isOutdated).toBe(true);
    });

    it('comes back when a trade window interrupts a count anew', async () => {
      await store([['luffy-s', 1, 0]], Date.now() - DAY_MS);
      fetchMock.mockImplementation((_input, init) => hangsUntilAborted(init));
      await draw();
      (widget()?.querySelector('.senkuro-popover-refresh') as HTMLElement).click();
      expect(widget()?.textContent).toBe('Обновление...');
      openTrade();
      await draw();
      expect(value()).toBe('486F');
    });

    it('is counted anew when it is old, whatever the store holds', async () => {
      await store([['luffy-s', 1, 0]], Date.now() - DAY_MS);
      fetchMock.mockImplementation((_input: unknown, init?: RequestInit) =>
        Promise.resolve(operationOf(init) === 'User' ? reply({ user: { id: 'u1', name: 'phaivroh' } }) : cardsReply(init, ['soran-f']))
      );
      await draw();
      (widget()?.querySelector('.senkuro-popover-refresh') as HTMLElement).click();
      await until(() => value() === '1F');
      expect(value()).toBe('1F');
      expect(isShownOld()).toBe(false);
    });
  });

  describe('a count that is no longer wanted', () => {
    it('stops when the lists of the profile are refreshed', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      fetchMock.mockImplementation((_input, init) => hangsUntilAborted(init));
      await draw();
      (widget() as HTMLElement).click();
      await settle();
      const [, init] = fetchMock.mock.calls[0] ?? [];
      expect(init?.signal?.aborted).toBe(false);
      await chip.outdate('phaivroh');
      expect(init?.signal?.aborted).toBe(true);
    });

    it('stores no pages of a count it stopped', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      let cardsAsked = 0;
      fetchMock.mockImplementation((_input: unknown, init?: RequestInit) => {
        if (operationOf(init) === 'User') return Promise.resolve(reply({ user: { id: 'u1', name: 'phaivroh' } }));
        return ++cardsAsked === 1 ? Promise.resolve(cardsReply(init, ['luffy-s', 'nami-a', 'zoro-r'], 1)) : hangsUntilAborted(init);
      });
      await draw();
      (widget() as HTMLElement).click();
      await until(() => cardsAsked === 2);
      await chip.outdate('phaivroh');
      for (let pass = 0; pass < 10; pass++) await settle();
      expect((await storedCollections()) ?? {}).toEqual({});
    });
  });

  describe('on a profile page', () => {
    it('does nothing when not on a profile page', () => {
      window.history.pushState({}, '', '/cards/soran-f');
      chip.sync({ database: db, valuation: plain });
      expect(widget()).toBeNull();
    });

    it('puts no chip into the server-rendered header before the site has mounted its app, and draws it once it has', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      document.documentElement.removeAttribute(APP_MOUNTED_ATTRIBUTE);
      await draw();
      expect(widget()).toBeNull();
      document.documentElement.setAttribute(APP_MOUNTED_ATTRIBUTE, '');
      await draw();
      expect(widget()).not.toBeNull();
    });

    it('draws nothing until the store has answered', () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      chip.sync({ database: db, valuation: plain });
      expect(widget()).toBeNull();
    });

    it('puts a count button next to the nickname and asks the site for nothing until it is clicked', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = `
        <div class="client-panel__info">
          <div class="client-header">
            <header><h1 class="caption">phaivroh</h1></header>
            <a href="/levels">8</a>
          </div>
        </div>
      `;
      await draw();
      expect(widget()?.classList.contains('senkuro-profile-f-chip')).toBe(true);
      expect(widget()?.textContent).toContain('Посчитать ценность');
      expect(widget()?.querySelector('.senkuro-chip-spinner')).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();

      (widget() as HTMLElement).click();
      expect(widget()?.textContent).toContain('Считаем F...');
      expect(widget()?.querySelectorAll('.senkuro-f-chip-content > .senkuro-chip-spinner, .senkuro-f-chip-content > .senkuro-f-text')).toHaveLength(2);
    });

    it('shows a collection another tab counted without a click or a request', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      await store([
        ['luffy-s', 1, 0],
        ['soran-f', 2, 0],
      ]);
      await draw();
      expect(value()).toBe('488F');
      expect(widget()?.querySelectorAll('.senkuro-popover-row')).toHaveLength(2);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('formats popover with the bank value of shards, the shard count and R first', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      await store([
        ['luffy-s', 1, 0],
        ['zoro-r', 2, 0],
        ['nami-a', 1, 1],
        ['zoro-r', 1, 1],
      ]);
      await draw();
      const popover = widget()?.querySelector('.senkuro-profile-f-popover');
      const [bank, cards] = [...(popover?.querySelectorAll('.senkuro-row-val') ?? [])].map((cell) => cell.textContent);
      expect(bank).toBe('4R 2oR 2S 1oA');
      expect(cards).toBe('2R 1oR 1S 1oA');
      expect(popover?.querySelector('.senkuro-rank-r')?.textContent).toBe('4R');
      expect(popover?.querySelector('.senkuro-popover-meta > div')?.textContent).toBe('Всего: 3 карт · 2 осколков');
    });

    it('keeps an R card without a price first and highlighted as R, with the mark of a missing price', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      await store([
        ['luffy-s', 1, 0],
        ['new-hero-r', 1, 0],
      ]);
      await draw();
      const popover = widget()?.querySelector('.senkuro-profile-f-popover');
      const [, cards] = [...(popover?.querySelectorAll('.senkuro-row-val') ?? [])].map((cell) => cell.textContent);
      expect(cards).toBe('1R? 1S');
      const highlighted = popover?.querySelector('.senkuro-rank-r');
      expect(highlighted?.textContent).toBe('1R?');
      expect(highlighted?.getAttribute('title')).toBe('? - нет цены в базе (посчитаны по 1.25)');
    });

    it('lists cards and shards the database does not know under ?, so the cards row adds up to the totals', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      await store([
        ['luffy-s', 1, 0],
        ['brand-new-s', 2, 0],
        ['brand-new-s', 2, 1],
      ]);
      await draw();
      const popover = widget()?.querySelector('.senkuro-profile-f-popover');
      const [, cards] = [...(popover?.querySelectorAll('.senkuro-row-val') ?? [])].map((cell) => cell.textContent);
      expect(cards).toBe('1S 2S? 2oS?');
      expect([...(popover?.querySelectorAll('span[title]') ?? [])].map((item) => [item.textContent, item.getAttribute('title')])).toEqual([
        ['2S?', '? - нет цены в базе (посчитаны по 1.25)'],
        ['2oS?', '? - нет цены в базе (посчитаны по 1.25)'],
      ]);
      expect(popover?.querySelector('.senkuro-popover-meta > div')?.textContent).toBe('Всего: 3 карт · 2 осколков');
    });

    describe('popover position', () => {
      const POPOVER_RECT = { left: 300, right: 650 } as DOMRect;
      const SHIFT = '--senkuro-popover-shift';

      const shiftOf = () => widget()?.querySelector<HTMLElement>('.senkuro-profile-f-popover')?.style.getPropertyValue(SHIFT);

      const underCursor = (isHovered: boolean) => {
        const matches = Reflect.get(Element.prototype, 'matches') as (this: Element, selector: string) => boolean;
        vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
          return selector === ':hover' ? isHovered && this.id === WIDGET_ID : matches.call(this, selector);
        });
      };

      beforeEach(() => {
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
          return this.classList.contains('senkuro-profile-f-popover') ? POPOVER_RECT : new DOMRect();
        });
        vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(500);
      });

      afterEach(() => {
        vi.restoreAllMocks();
      });

      const showCollection = async () => {
        window.history.pushState({}, '', '/users/phaivroh');
        document.body.innerHTML = header;
        await store([['luffy-s', 1, 0]]);
        await draw();
      };

      it('pulls the popover back into the window when it appears under the cursor', async () => {
        underCursor(true);
        await showCollection();
        expect(shiftOf()).toBe('-150px');
      });

      it('pulls a popover back into the window when it is redrawn while it is open', async () => {
        underCursor(false);
        await showCollection();
        widget()?.querySelector('button')?.click();
        chip.sync({ database: db, valuation: { ...plain, commission: true } });
        expect(shiftOf()).toBe('-150px');
      });

      it('leaves the popover where it is until the cursor enters the chip', async () => {
        underCursor(false);
        await showCollection();
        expect(shiftOf()).toBe('');
        widget()?.dispatchEvent(new MouseEvent('mouseenter'));
        expect(shiftOf()).toBe('-150px');
      });
    });

    it('works on /users/phaivroh/cards subpage as well', async () => {
      window.history.pushState({}, '', '/users/phaivroh/cards');
      document.body.innerHTML = header;
      await draw();
      expect(widget()?.dataset.slug).toBe('phaivroh');
    });

    it('recalculates when the valuation changes without loading the cards again', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      await store([['luffy-s', 1, 0]]);
      await draw();
      expect(value()).toBe('486F');
      chip.sync({ database: db, valuation: { ...plain, commission: true } });
      expect(value()).toBe('388.8F');
      chip.sync({ database: db, valuation: { ...plain, valueBySplit: true } });
      expect(value()).toBe('64F');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('recalculates when shards are left out of the value, keeping them in the lists', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      await store([
        ['luffy-s', 1, 0],
        ['soran-f', 1, 1],
      ]);
      await draw();
      expect(value()).toBe('487F');
      chip.sync({ database: db, valuation: { ...plain, excludeShards: true } });
      expect(value()).toBe('486F');
      expect(widget()?.querySelector('.senkuro-popover-meta')?.textContent).toContain('1 осколков');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('leaves listening on the page to the content script, so nothing of it outlives the extension', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      await store([['luffy-s', 1, 0]]);
      const listen = vi.spyOn(document, 'addEventListener');
      await draw();
      for (const commission of [true, false, true, false]) chip.sync({ database: db, valuation: { ...plain, commission } });
      expect(listen).not.toHaveBeenCalled();
    });

    it('gives a keyboard user a real button for the count, which a press on Enter or Space reaches', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      await draw();
      const button = widget()?.querySelector('button');
      expect(button?.type).toBe('button');
      expect(button?.textContent).toBe('Посчитать ценность');
      button?.click();
      expect(widget()?.textContent).toContain('Считаем F...');
    });

    it('keeps the keyboard focus on the chip button through the count and the summary', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      fetchMock.mockImplementation((_input: unknown, init?: RequestInit) =>
        Promise.resolve(operationOf(init) === 'User' ? reply({ user: { id: 'u1', name: 'phaivroh' } }) : cardsReply(init, ['luffy-s']))
      );
      await draw();
      const button = widget()?.querySelector('button') as HTMLButtonElement;
      button.focus();
      button.click();
      expect(widget()?.textContent).toContain('Считаем F...');
      expect(document.activeElement).toBe(button);
      expect(button.getAttribute('aria-busy')).toBe('true');
      await until(() => widget()?.querySelector('.senkuro-f-value') !== null);
      expect(document.activeElement).toBe(button);
      expect(button.hasAttribute('aria-busy')).toBe(false);
      expect(button.getAttribute('aria-expanded')).toBe('false');
    });

    it('opens the value popover from a real button that says whether it is open, and outside clicks say it is closed', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      await store([['luffy-s', 1, 0]]);
      await draw();
      const trigger = widget()?.querySelector('button[aria-expanded]') as HTMLButtonElement;
      expect(trigger.type).toBe('button');
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      trigger.click();
      expect(trigger.getAttribute('aria-expanded')).toBe('true');
      expect(widget()?.classList.contains('senkuro-popover-active')).toBe(true);
      chip.closeOutside(new MouseEvent('click'));
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(widget()?.classList.contains('senkuro-popover-active')).toBe(false);
    });

    it('stays open on a click inside the popover, and says it is open when it is drawn again', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      await store([['luffy-s', 1, 0]]);
      await draw();
      const trigger = widget()?.querySelector('button') as HTMLButtonElement;
      trigger.click();
      const inside = new MouseEvent('click', { bubbles: true });
      widget()?.querySelector('.senkuro-popover-body')?.dispatchEvent(inside);
      chip.closeOutside(inside);
      expect(trigger.getAttribute('aria-expanded')).toBe('true');
      chip.sync({ database: db, valuation: { ...plain, commission: true } });
      expect(widget()?.classList.contains('senkuro-popover-active')).toBe(true);
      expect(trigger.getAttribute('aria-expanded')).toBe('true');
    });

    it('shows the value on the badge drawn again while the cards were still loading', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      let release: () => void = () => undefined;
      fetchMock.mockImplementation((_input: unknown, init?: RequestInit) =>
        operationOf(init) === 'User'
          ? Promise.resolve(reply({ user: { id: 'u1', name: 'phaivroh' } }))
          : new Promise<Response>((resolve) => {
              release = () => resolve(cardsReply(init, ['luffy-s']));
            })
      );
      await draw();
      (widget() as HTMLElement).click();
      await until(() => asked().includes('UserCards'));
      chip.leave();
      await draw();
      expect(widget()?.textContent).toContain('Считаем F...');
      release();
      await until(() => value() !== undefined);
      expect(value()).toBe('486F');
    });

    it('stops answering clicks with a reload once a retry has succeeded', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      await draw();
      (widget() as HTMLElement).click();
      await until(() => widget()?.textContent?.includes('ошибка (повторить)') ?? false);
      expect(widget()?.textContent).toContain('ошибка (повторить)');

      fetchMock.mockImplementation((_input: unknown, init?: RequestInit) =>
        Promise.resolve(operationOf(init) === 'User' ? reply({ user: { id: 'u1', name: 'phaivroh' } }) : cardsReply(init, ['luffy-s']))
      );
      (widget() as HTMLElement).click();
      await until(() => value() !== undefined);
      expect(value()).toBe('486F');

      const calls = fetchMock.mock.calls.length;
      (widget()?.querySelector('.senkuro-popover-meta') as HTMLElement).click();
      await settle();
      expect(fetchMock.mock.calls.length).toBe(calls);
    });

    it('does not calculate profile value or show badge when trade modal is open', () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = `
        ${header}
        <div class="modal-content modal-content--trade"></div>
      `;
      chip.sync({ database: db, valuation: plain });
      expect(widget()).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    describe('when a trade window interrupts the count', () => {
      beforeEach(() => {
        window.history.pushState({}, '', '/users/phaivroh');
        document.body.innerHTML = header;
      });

      it('stops loading without reporting an error', async () => {
        fetchMock.mockImplementation((_input: unknown, init?: RequestInit) =>
          operationOf(init) === 'User' ? Promise.resolve(reply({ user: { id: 'u1', name: 'phaivroh' } })) : hangsUntilAborted(init)
        );
        await draw();
        (widget() as HTMLElement).click();
        await until(() => asked().includes('UserCards'));
        expect(widget()?.textContent).toContain('Считаем F...');

        openTrade();
        chip.sync({ database: db, valuation: plain });
        await settle();
        expect(widget()?.textContent).not.toContain('ошибка (повторить)');
      });

      it('leaves a chip that can be clicked again, without waiting for another pass', async () => {
        fetchMock.mockImplementation((_input: unknown, init?: RequestInit) =>
          operationOf(init) === 'User' ? Promise.resolve(reply({ user: { id: 'u1', name: 'phaivroh' } })) : hangsUntilAborted(init)
        );
        await draw();
        (widget() as HTMLElement).click();
        await until(() => asked().includes('UserCards'));
        const modal = openTrade();
        chip.sync({ database: db, valuation: plain });
        await settle();
        expect(widget()?.textContent).toContain('Посчитать ценность');
        expect(widget()?.querySelector('.senkuro-chip-spinner')).toBeNull();

        modal.remove();
        const calls = fetchMock.mock.calls.length;
        (widget() as HTMLElement).click();
        expect(widget()?.textContent).toContain('Считаем F...');
        await until(() => fetchMock.mock.calls.length > calls);
        expect(fetchMock.mock.calls.length).toBeGreaterThan(calls);
      });

      it('counts again from the start once the window is gone', async () => {
        let cardsAsked = 0;
        fetchMock.mockImplementation((_input: unknown, init?: RequestInit) => {
          if (operationOf(init) === 'User') return Promise.resolve(reply({ user: { id: 'u1', name: 'phaivroh' } }));
          return ++cardsAsked === 1 ? hangsUntilAborted(init) : Promise.resolve(cardsReply(init, ['luffy-s', 'soran-f']));
        });
        await draw();
        (widget() as HTMLElement).click();
        await until(() => cardsAsked === 1);
        const modal = openTrade();
        chip.sync({ database: db, valuation: plain });
        await settle();
        modal.remove();

        (widget() as HTMLElement).click();
        await until(() => value() !== undefined);
        expect(value()).toBe('487F');
        expect(asked()).toEqual(['User', 'UserCards', 'User', 'UserCards']);
      });
    });

    it('offers another try when the site refuses, and counts on the next click', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      let cardsAsked = 0;
      fetchMock.mockImplementation((_input: unknown, init?: RequestInit) => {
        if (operationOf(init) === 'User') return Promise.resolve(reply({ user: { id: 'u1', name: 'phaivroh' } }));
        return Promise.resolve(++cardsAsked === 1 ? new Response('', { status: 500 }) : cardsReply(init, ['luffy-s', 'soran-f']));
      });
      await draw();
      (widget() as HTMLElement).click();
      await until(() => widget()?.textContent?.includes('ошибка (повторить)') ?? false);
      expect(widget()?.textContent).toContain('ошибка (повторить)');

      (widget() as HTMLElement).click();
      await until(() => value() !== undefined);
      expect(value()).toBe('487F');
    });

    it('counts from scratch when asked to refresh and stores the new cards', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      await store([['luffy-s', 1, 0]]);
      await draw();
      expect(value()).toBe('486F');

      fetchMock.mockImplementation((_input: unknown, init?: RequestInit) =>
        Promise.resolve(operationOf(init) === 'User' ? reply({ user: { id: 'u1', name: 'phaivroh' } }) : cardsReply(init, ['soran-f']))
      );
      (widget()?.querySelector('.senkuro-popover-refresh') as HTMLElement).click();
      await until(() => value() === '1F');
      expect(value()).toBe('1F');
      expect(asked()).toEqual(['User', 'UserCards']);
      await settle();
      expect((await storedCollections())?.phaivroh?.cards).toEqual([['soran-f', 1, 0]]);
    });

    it('uses a count another tab finished after this tab drew its button', async () => {
      window.history.pushState({}, '', '/users/phaivroh');
      document.body.innerHTML = header;
      await draw();
      expect(widget()?.textContent).toContain('Посчитать ценность');
      await store([['luffy-s', 1, 0]]);
      (widget() as HTMLElement).click();
      await until(() => value() !== undefined);
      expect(value()).toBe('486F');
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
