import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RefreshOutcome } from '../utils/shared/refresh-signal';
import { MODAL_REFRESH_CLASS, syncModalRefreshButtons, type ModalRefreshHost } from '../utils/trades/modal-refresh';

const HINT = ' Выбери до 50 карт, которые готов отдать взамен';

const modalHtml = ({
  title = 'Твои карточки',
  hint = HINT,
  hasList = true,
  hasToolbar = true,
}: { title?: string; hint?: string; hasList?: boolean; hasToolbar?: boolean } = {}) => `
  <div class="modal-content modal-content--trade">
    <header class="modal-trade__header">
      <div class="modal-trade__header-headline"><h4 class="caption">${title}</h4><div class="modal-trade__header-hint">${hint}</div></div>
      <button class="button button--secondary button--icon button-size--md" type="button" id="close"><svg></svg></button>
    </header>
    <div class="modal-trade__body">
      ${hasToolbar ? '<div class="modal-trade__header-form"><div class="v-popper"><button id="sort" type="button">Сортировка</button></div><button id="direction" type="button">Сначала</button><div class="v-popper" id="filters"></div></div>' : ''}
      ${hasList ? '<div class="modal-trade__body-result"><div class="card-collect-preview"></div></div>' : ''}
    </div>
  </div>`;

const findButton = () => document.querySelector<HTMLButtonElement>(`.${MODAL_REFRESH_CLASS}`);
const findToolbar = () => document.querySelector('.modal-trade__header-form') as HTMLElement;
const findHeader = () => document.querySelector('.modal-trade__header') as HTMLElement;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

interface Rig {
  host: ModalRefreshHost;
  answer: (outcome: RefreshOutcome) => void;
  setReady: (isReady: boolean) => void;
}

const createRig = (): Rig => {
  let isReady = true;
  let answer: (outcome: RefreshOutcome) => void = () => undefined;
  const host: ModalRefreshHost = {
    isReady: () => isReady,
    refresh: vi.fn(
      () =>
        new Promise<RefreshOutcome>((resolve) => {
          answer = resolve;
        })
    ),
  };
  return { host, answer: (outcome) => answer(outcome), setReady: (next) => (isReady = next) };
};

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('syncModalRefreshButtons', () => {
  it('puts an icon button at the end of the list toolbar of a window that lists cards, built from the site button classes', () => {
    document.body.innerHTML = modalHtml();
    syncModalRefreshButtons(createRig().host);
    const added = findButton();
    expect(added).not.toBeNull();
    expect(findToolbar().lastElementChild).toBe(added);
    expect([...findToolbar().children].map((child) => child.tagName)).toEqual(['DIV', 'BUTTON', 'DIV', 'BUTTON']);
    expect(added?.className).toBe(`button button--secondary button--icon button-size--md ${MODAL_REFRESH_CLASS}`);
    expect(added?.type).toBe('button');
    expect(added?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('carries no text: the icon is enough, as on the close button of the site', () => {
    document.body.innerHTML = modalHtml();
    syncModalRefreshButtons(createRig().host);
    const added = findButton();
    expect(added?.textContent).toBe('');
    expect(added?.hasAttribute('title')).toBe(false);
    expect(added?.hasAttribute('aria-label')).toBe(false);
  });

  it('leaves the header exactly as the site drew it, so its height and the texts the other modules read stay the same', () => {
    document.body.innerHTML = modalHtml();
    const before = findHeader().outerHTML;
    syncModalRefreshButtons(createRig().host);
    expect(findHeader().outerHTML).toBe(before);
  });

  it('is there once however often it runs', () => {
    document.body.innerHTML = modalHtml();
    const { host } = createRig();
    syncModalRefreshButtons(host);
    const first = findButton();
    syncModalRefreshButtons(host);
    syncModalRefreshButtons(host);
    expect(document.querySelectorAll(`.${MODAL_REFRESH_CLASS}`)).toHaveLength(1);
    expect(findButton()).toBe(first);
  });

  it('puts the button back at the end of the toolbar when the site added something after it', () => {
    document.body.innerHTML = modalHtml();
    const { host } = createRig();
    syncModalRefreshButtons(host);
    const own = findButton() as HTMLElement;
    findToolbar().append(document.createElement('span'));
    syncModalRefreshButtons(host);
    expect(findButton()).toBe(own);
    expect(findToolbar().lastElementChild).toBe(own);
  });

  it('is made again after the site drew the toolbar anew', () => {
    document.body.innerHTML = modalHtml();
    const { host } = createRig();
    syncModalRefreshButtons(host);
    document.body.innerHTML = modalHtml();
    expect(findButton()).toBeNull();
    syncModalRefreshButtons(host);
    expect(document.querySelectorAll(`.${MODAL_REFRESH_CLASS}`)).toHaveLength(1);
  });

  it('is not in the step that lists the catalog, and is taken away when the window turns into it', () => {
    document.body.innerHTML = modalHtml({ title: 'Выбор карт из общего каталога' });
    const { host } = createRig();
    syncModalRefreshButtons(host);
    expect(findButton()).toBeNull();
    document.body.innerHTML = modalHtml();
    syncModalRefreshButtons(host);
    expect(findButton()).not.toBeNull();
    (document.querySelector('.modal-trade__header h4') as HTMLElement).textContent = 'Выбор карт из общего каталога';
    syncModalRefreshButtons(host);
    expect(findButton()).toBeNull();
  });

  it('is not in a window that draws no list, nor in one with no toolbar to stand in', () => {
    const { host } = createRig();
    document.body.innerHTML = modalHtml({ hasList: false });
    syncModalRefreshButtons(host);
    expect(findButton()).toBeNull();
    document.body.innerHTML = modalHtml({ hasToolbar: false });
    syncModalRefreshButtons(host);
    expect(findButton()).toBeNull();
  });

  it('waits for the page guard, and goes if the guard is not ready any more', () => {
    document.body.innerHTML = modalHtml();
    const { host, setReady } = createRig();
    setReady(false);
    syncModalRefreshButtons(host);
    expect(findButton()).toBeNull();
    setReady(true);
    syncModalRefreshButtons(host);
    expect(findButton()).not.toBeNull();
    setReady(false);
    syncModalRefreshButtons(host);
    expect(findButton()).toBeNull();
  });

  it('puts a button into every window of the page and ignores a page with none', () => {
    const { host } = createRig();
    syncModalRefreshButtons(host);
    document.body.innerHTML = modalHtml() + modalHtml({ title: 'Выбор карточек' });
    syncModalRefreshButtons(host);
    expect(document.querySelectorAll(`.${MODAL_REFRESH_CLASS}`)).toHaveLength(2);
  });
});

describe('pressing the button', () => {
  const press = () => {
    document.body.innerHTML = modalHtml();
    const rig = createRig();
    syncModalRefreshButtons(rig.host);
    findButton()?.click();
    return rig;
  };

  it('asks the page to refresh the lists of the window and keeps the button busy until it has answered', async () => {
    const { host, answer } = press();
    expect(host.refresh).toHaveBeenCalledTimes(1);
    expect(findButton()?.getAttribute('aria-disabled')).toBe('true');
    expect(findButton()?.getAttribute('aria-busy')).toBe('true');
    answer('done');
    await settle();
    expect(findButton()?.hasAttribute('aria-disabled')).toBe(false);
    expect(findButton()?.hasAttribute('aria-busy')).toBe(false);
  });

  it('gives the button back whatever the answer was, and never reloads the page, which would drop the selection', async () => {
    for (const outcome of ['nothing', 'failed'] as const) {
      const { answer } = press();
      answer(outcome);
      await settle();
      expect(findButton()?.hasAttribute('aria-disabled')).toBe(false);
    }
  });

  it('runs once however many times it is pressed', async () => {
    const { host, answer } = press();
    const pressed = findButton();
    pressed?.click();
    pressed?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    answer('done');
    await settle();
    expect(host.refresh).toHaveBeenCalledTimes(1);
  });

  it('stays busy through the sync the page makes while it works', () => {
    const { host } = press();
    syncModalRefreshButtons(host);
    expect(findButton()?.getAttribute('aria-disabled')).toBe('true');
  });
});
