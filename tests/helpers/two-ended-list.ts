import type { WalkPage } from '../../utils/shared/list-walk';

export const cardIds = (count: number, prefix = 'card'): string[] => Array.from({ length: count }, (_, index) => `${prefix}-${index + 1}`);

export function pageFrom(ids: readonly string[], after: string | null, end: 'head' | 'tail', pageSize: number): WalkPage<string> {
  const ordered = end === 'head' ? [...ids] : [...ids].reverse();
  const start = after === null ? 0 : ordered.indexOf(after) + 1;
  const rows = ordered.slice(start, start + pageSize);
  return { rows, hasNextPage: start + rows.length < ordered.length, endCursor: rows.at(-1) ?? null, totalCount: ids.length };
}
