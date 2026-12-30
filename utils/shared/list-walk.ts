export interface WalkPage<Row> {
  rows: Row[];
  endCursor: string | null;
  hasNextPage: boolean;
  totalCount: number | null;
}

export interface WalkCursors {
  head: string | null;
  tail: string | null;
}

export interface WalkStep<Row> {
  head: Row[];
  tail: Row[];
}

export interface ListWalk<Row> {
  cursors: () => WalkCursors;
  take: (head: WalkPage<Row>, tail: WalkPage<Row>) => WalkStep<Row>;
  isDone: () => boolean;
  rows: () => Row[];
  loadedCount: () => number;
  totalCount: () => number | null;
}

interface WalkEnd<Row> {
  cursor: string | null;
  rows: Row[];
  keys: Set<string>;
}

const createEnd = <Row>(): WalkEnd<Row> => ({ cursor: null, rows: [], keys: new Set() });

const isLastPage = <Row>({ hasNextPage, endCursor }: WalkPage<Row>): boolean => !hasNextPage || endCursor === null;

export function createListWalk<Row>(keyOf: (row: Row) => string | null): ListWalk<Row> {
  const head = createEnd<Row>();
  const tail = createEnd<Row>();
  let totalCount: number | null = null;
  let isDone = false;

  const loadedCount = (): number => head.rows.length + tail.rows.length;

  const advance = (end: WalkEnd<Row>, opposite: WalkEnd<Row>, page: WalkPage<Row>): boolean => {
    let hasMet = false;
    for (const row of page.rows) {
      const key = keyOf(row);
      if (key === null || end.keys.has(key)) continue;
      if (opposite.keys.has(key)) {
        hasMet = true;
        continue;
      }
      end.keys.add(key);
      end.rows.push(row);
    }
    end.cursor = page.endCursor;
    return hasMet;
  };

  return {
    cursors: () => ({ head: head.cursor, tail: tail.cursor }),
    take(headPage, tailPage) {
      const [headCount, tailCount] = [head.rows.length, tail.rows.length];
      const hasHeadMet = advance(head, tail, headPage);
      const hasTailMet = advance(tail, head, tailPage);
      totalCount = headPage.totalCount;
      const missingCount = totalCount === null ? 0 : totalCount - loadedCount();
      const haveEndsMet = (hasHeadMet || hasTailMet) && missingCount < Math.max(headPage.rows.length, tailPage.rows.length);
      isDone = haveEndsMet || isLastPage(headPage) || isLastPage(tailPage) || (totalCount !== null && missingCount <= 0);
      return { head: head.rows.slice(headCount), tail: tail.rows.slice(tailCount) };
    },
    isDone: () => isDone,
    rows: () => [...head.rows, ...[...tail.rows].reverse()],
    loadedCount,
    totalCount: () => totalCount,
  };
}
