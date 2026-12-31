import { describe, expect, it } from 'vitest';

import { listOrderSignal, listRowsSignal, listStateSignal, listViewSignal, type ScopedOrder, type ScopedRows } from '../utils/shared/list-signal';

const event = (detail?: unknown) => new CustomEvent('x', detail === undefined ? undefined : { detail });

describe('the switch', () => {
  it('says whether the view is wanted, for which list, and in which order', () => {
    expect(listViewSignal.read(event(listViewSignal.encode({ scope: 'grid', isOn: true, sort: 'price' })))).toEqual({
      scope: 'grid',
      isOn: true,
      sort: 'price',
    });
    expect(listViewSignal.read(event(listViewSignal.encode({ scope: 'picker', isOn: false, sort: 'site' })))).toEqual({
      scope: 'picker',
      isOn: false,
      sort: 'site',
    });
  });

  it('is not read from anything else, nor without a list it knows', () => {
    for (const detail of [
      undefined,
      'nonsense',
      '{}',
      '{"scope":"grid","isOn":1,"sort":"price"}',
      '{"isOn":true,"sort":"price"}',
      '{"scope":"deck","isOn":true,"sort":"price"}',
      '{"scope":"grid","isOn":true}',
      '{"scope":"grid","isOn":true,"sort":"rank"}',
      '[true]',
      5,
      { isOn: true },
    ]) {
      expect(listViewSignal.read(event(detail))).toBeNull();
    }
  });
});

describe('the state', () => {
  it('names the list, the state and how far the list is', () => {
    expect(listStateSignal.read(event(listStateSignal.encode({ scope: 'grid', name: 'loading', loaded: 40, total: 100 })))).toEqual({
      scope: 'grid',
      name: 'loading',
      loaded: 40,
      total: 100,
    });
    expect(listStateSignal.read(event(listStateSignal.encode({ scope: 'picker', name: 'failed', loaded: 0, total: null })))).toEqual({
      scope: 'picker',
      name: 'failed',
      loaded: 0,
      total: null,
    });
  });

  it('is not read when the list, the name or the count is not one', () => {
    for (const detail of [
      '{"scope":"grid","name":"done","loaded":0}',
      '{"scope":"grid","name":"loading","loaded":-1}',
      '{"scope":"grid","name":"loading","loaded":1.5}',
      '{"scope":"grid","name":"loading"}',
      '{"name":"loading","loaded":0}',
      'nonsense',
      undefined,
    ]) {
      expect(listStateSignal.read(event(detail))).toBeNull();
    }
    expect(listStateSignal.read(event('{"scope":"grid","name":"loading","loaded":3,"total":"7"}'))).toEqual({
      scope: 'grid',
      name: 'loading',
      loaded: 3,
      total: null,
    });
  });
});

describe('the rows', () => {
  const fact = { slug: 'a-a', cardId: 'Q0FSRDox', rank: 'S', name: 'Имя', names: 'Имя Name', isShard: false, isLocked: true };

  it('carry the list and the view they belong to and what is known of each card, from both ends of the list', () => {
    const rows: ScopedRows = {
      scope: 'picker',
      viewId: 4,
      head: [fact],
      tail: [{ slug: null, cardId: null, rank: null, name: null, names: null, isShard: true, isLocked: false }],
      isWhole: false,
    };
    expect(listRowsSignal.read(event(listRowsSignal.encode(rows)))).toEqual(rows);
  });

  it('are not read when a card is not described, an end is missing or the list is not named', () => {
    const rows = { scope: 'grid', viewId: 1, head: [fact], tail: [], isWhole: true };
    expect(listRowsSignal.read(event(JSON.stringify(rows)))).toEqual(rows);
    for (const change of [
      { head: [{ ...fact, slug: 1 }] },
      { head: [{ ...fact, isLocked: undefined }] },
      { head: [null] },
      { tail: undefined },
      { tail: 'a' },
      { isWhole: undefined },
      { viewId: -1 },
      { scope: undefined },
    ]) {
      expect(listRowsSignal.read(event(JSON.stringify({ ...rows, ...change })))).toBeNull();
    }
  });
});

describe('the order', () => {
  const order: ScopedOrder = { scope: 'grid', viewId: 4, revision: 2, isContinued: false, descending: [2, 0, -1], ascending: [-1, 0, 2] };

  it('carries the list, both directions for the view, the revision and whether the question is the same', () => {
    expect(listOrderSignal.read(event(listOrderSignal.encode(order)))).toEqual(order);
  });

  it('is not read when a part is missing or is not a list of places', () => {
    for (const change of [
      { ascending: undefined },
      { ascending: ['0'] },
      { descending: [0.5] },
      { revision: 1.5 },
      { isContinued: undefined },
      { scope: undefined },
    ]) {
      expect(listOrderSignal.read(event(JSON.stringify({ ...order, ...change })))).toBeNull();
    }
    expect(listOrderSignal.read(event('nonsense'))).toBeNull();
  });
});
