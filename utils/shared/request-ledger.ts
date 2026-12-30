import { parseJson } from './json';
import { MS_PER_SECOND } from './time';

export const REQUEST_WINDOW_MS = 10.5 * MS_PER_SECOND;
export const REQUEST_ROOM = 24;

const REFUSAL_SUSPECT_COUNT = 20;
const LEDGER_KEY = 'senkutools:requests';

export interface LedgerShelf {
  read: () => string | null;
  write: (text: string) => void;
}

export interface RequestLedger {
  note: () => void;
  noteFailure: () => void;
  close: () => void;
  waitMs: () => number;
}

interface LedgerRecord {
  sentAt: number[];
  closedUntil: number;
}

export function createStorageShelf(findStorage: () => Storage): LedgerShelf {
  let kept: string | null = null;
  return {
    read() {
      try {
        return findStorage().getItem(LEDGER_KEY);
      } catch {
        return kept;
      }
    },
    write(text) {
      kept = text;
      try {
        findStorage().setItem(LEDGER_KEY, text);
      } catch {
        return;
      }
    },
  };
}

function readRecord(text: string | null, now: number): LedgerRecord {
  const { sentAt, closedUntil } = ((text === null ? null : parseJson(text)) ?? {}) as { sentAt?: unknown; closedUntil?: unknown };
  const isInWindow = (time: unknown): time is number => typeof time === 'number' && time > now - REQUEST_WINDOW_MS && time <= now;
  const isBelievable = typeof closedUntil === 'number' && closedUntil <= now + REQUEST_WINDOW_MS;
  return { sentAt: Array.isArray(sentAt) ? sentAt.filter(isInWindow) : [], closedUntil: isBelievable ? closedUntil : 0 };
}

export function createRequestLedger(shelf: LedgerShelf, readClock: () => number = Date.now): RequestLedger {
  const change = (update: (record: LedgerRecord, now: number) => LedgerRecord): void => {
    const now = readClock();
    shelf.write(JSON.stringify(update(readRecord(shelf.read(), now), now)));
  };
  const close = (): void => change((record, now) => ({ ...record, closedUntil: now + REQUEST_WINDOW_MS }));
  return {
    note: () => change((record, now) => ({ ...record, sentAt: [...record.sentAt, now] })),
    noteFailure() {
      if (readRecord(shelf.read(), readClock()).sentAt.length >= REFUSAL_SUSPECT_COUNT) close();
    },
    close,
    waitMs() {
      const now = readClock();
      const { sentAt, closedUntil } = readRecord(shelf.read(), now);
      const blocking = sentAt.at(-REQUEST_ROOM);
      return Math.max(0, closedUntil - now, blocking === undefined ? 0 : blocking + REQUEST_WINDOW_MS - now);
    },
  };
}

export const createPageLedger = (): RequestLedger => createRequestLedger(createStorageShelf(() => window.localStorage));
