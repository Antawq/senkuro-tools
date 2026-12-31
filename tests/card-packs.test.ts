import { describe, expect, it, vi } from 'vitest';

import { fetchCardPacks, findPacks } from '../utils/shared/card-packs';

const answer = (nodes: unknown[]) => {
  const send = vi.fn<typeof fetch>(() =>
    Promise.resolve(new Response(JSON.stringify({ data: { cardPacks: { edges: nodes.map((node) => ({ node })) } } }), { status: 200 }))
  );
  return { send, transport: { fetch: send, sleep: () => Promise.resolve(), random: () => 0 } };
};

const HALLOWEEN = {
  titles: [
    { lang: 'EN', content: 'Trick or Treat' },
    { lang: 'RU', content: 'Сладость или гадость' },
  ],
  cards: [{ slug: '@22864' }, { slug: '@1' }, { slug: 'odd' }, null],
};

describe('the packs of the site', () => {
  it('come in one request without a token, under their Russian name, with the ids their cards have in a list', async () => {
    const { send, transport } = answer([HALLOWEEN]);
    const [pack] = await fetchCardPacks(transport);
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(send.mock.calls[0]?.[1]?.headers)).not.toContain('uthorization');
    expect(pack?.title).toBe('Сладость или гадость');
    expect([...(pack?.cardIds ?? [])].map((cardId) => atob(cardId))).toEqual(['CARD:22864', 'CARD:1']);
    expect(pack?.cardIds.has('Q0FSRDoyMjg2NA')).toBe(true);
  });

  it('are left out without cards or a name, as the packs of all cards are', async () => {
    const { transport } = answer([{ ...HALLOWEEN, cards: [] }, { titles: [], cards: [{ slug: '@1' }] }, null]);
    expect(await fetchCardPacks(transport)).toEqual([]);
  });

  it('are found by words of the name in any language', async () => {
    const { transport } = answer([HALLOWEEN]);
    const packs = await fetchCardPacks(transport);
    expect([['гадость'], ['trick', 'treat'], []].map((words) => findPacks(packs, words).length)).toEqual([1, 1, 1]);
    expect(findPacks(packs, ['земли'])).toEqual([]);
  });
});
