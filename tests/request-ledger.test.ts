import { describe, expect, it } from 'vitest';

import { createRequestLedger, createStorageShelf, REQUEST_ROOM, REQUEST_WINDOW_MS, type LedgerShelf } from '../utils/shared/request-ledger';

const createShelf = (text: string | null = null): LedgerShelf & { text: string | null } => ({
  text,
  read() {
    return this.text;
  },
  write(next) {
    this.text = next;
  },
});

const createClock = (start = 1_000_000) => {
  let now = start;
  return { read: () => now, pass: (delayMs: number) => (now += delayMs) };
};

const noteMany = (note: () => void, count: number) => Array.from({ length: count }).forEach(note);

const DAMAGED = ['junk', '{}', '[]', 'null', '{"sentAt":"x","closedUntil":"y"}', '{"sentAt":[null,"1"],"closedUntil":null}'];

describe('createRequestLedger', () => {
  it('lets requests through while there is room in the window', () => {
    const ledger = createRequestLedger(createShelf(), createClock().read);
    noteMany(ledger.note, REQUEST_ROOM - 1);
    expect(ledger.waitMs()).toBe(0);
  });

  it('holds the next request until the oldest one leaves the window', () => {
    const clock = createClock();
    const ledger = createRequestLedger(createShelf(), clock.read);
    ledger.note();
    clock.pass(2000);
    noteMany(ledger.note, REQUEST_ROOM - 1);
    expect(ledger.waitMs()).toBe(REQUEST_WINDOW_MS - 2000);
    clock.pass(REQUEST_WINDOW_MS - 2000);
    expect(ledger.waitMs()).toBe(0);
  });

  it('shares one count between everything that writes to the same shelf', () => {
    const clock = createClock();
    const shelf = createShelf();
    noteMany(createRequestLedger(shelf, clock.read).note, REQUEST_ROOM);
    expect(createRequestLedger(shelf, clock.read).waitMs()).toBe(REQUEST_WINDOW_MS);
  });

  it('keeps silent for a whole window after a refusal', () => {
    const clock = createClock();
    const ledger = createRequestLedger(createShelf(), clock.read);
    ledger.close();
    expect(ledger.waitMs()).toBe(REQUEST_WINDOW_MS);
    clock.pass(REQUEST_WINDOW_MS);
    expect(ledger.waitMs()).toBe(0);
  });

  it('takes an unreadable answer for a refusal only when many requests went out just before it', () => {
    const ledger = createRequestLedger(createShelf(), createClock().read);
    noteMany(ledger.note, 3);
    ledger.noteFailure();
    expect(ledger.waitMs()).toBe(0);
    noteMany(ledger.note, REQUEST_ROOM - 4);
    ledger.noteFailure();
    expect(ledger.waitMs()).toBe(REQUEST_WINDOW_MS);
  });

  it.each(DAMAGED)('starts over from a damaged record: %s', (text) => {
    const ledger = createRequestLedger(createShelf(text), createClock().read);
    expect(ledger.waitMs()).toBe(0);
    ledger.note();
    expect(ledger.waitMs()).toBe(0);
  });

  it('does not believe a silence or a request from the future, as after a clock change', () => {
    const clock = createClock();
    const ahead = clock.read() + 60 * 60 * 1000;
    const sentAt = Array.from({ length: REQUEST_ROOM }, () => ahead);
    const ledger = createRequestLedger(createShelf(JSON.stringify({ sentAt, closedUntil: ahead })), clock.read);
    expect(ledger.waitMs()).toBe(0);
  });

  it('drops the requests that left the window, so the record does not grow', () => {
    const clock = createClock();
    const shelf = createShelf();
    const ledger = createRequestLedger(shelf, clock.read);
    noteMany(ledger.note, 5);
    clock.pass(REQUEST_WINDOW_MS);
    ledger.note();
    expect((JSON.parse(shelf.text ?? '') as { sentAt: number[] }).sentAt).toEqual([clock.read()]);
  });
});

describe('createStorageShelf', () => {
  it('keeps the record in the storage it is given', () => {
    window.localStorage.clear();
    createStorageShelf(() => window.localStorage).write('kept');
    expect(createStorageShelf(() => window.localStorage).read()).toBe('kept');
    window.localStorage.clear();
  });

  it('keeps the record for itself when the page forbids storage', () => {
    const shelf = createStorageShelf(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(shelf.read()).toBeNull();
    shelf.write('kept');
    expect(shelf.read()).toBe('kept');
  });
});
