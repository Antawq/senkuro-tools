import { describe, expect, it, vi } from 'vitest';

import type { NameBook } from '../utils/shared/card-tables';
import { createNameSource } from '../utils/shared/name-source';

const book: NameBook = new Map([['alpha-f', { name: 'Альфа', manga: 'Наруто' }]]);

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const setup = () => {
  const load = vi.fn<() => Promise<NameBook>>(() => Promise.resolve(book));
  const loaded = vi.fn<() => void>();
  return { load, loaded, names: createNameSource(load, loaded) };
};

describe('the source of names', () => {
  it('reads nothing until a name is needed, then reads once and says so', async () => {
    const { load, loaded, names } = setup();
    expect(names.read()).toBeNull();
    expect(load).not.toHaveBeenCalled();
    names.request();
    names.request();
    await settle();
    names.request();
    expect(load).toHaveBeenCalledTimes(1);
    expect(loaded).toHaveBeenCalledTimes(1);
    expect(names.read()).toBe(book);
  });

  it('starts reading when a name is looked up, and tells a card without a name from a name that is not read yet', async () => {
    const { load, names } = setup();
    expect(names.find('alpha-f')).toBeUndefined();
    expect(load).toHaveBeenCalledTimes(1);
    await settle();
    expect([names.find('alpha-f'), names.find('beta-f')]).toEqual(['Альфа', null]);
  });
});
