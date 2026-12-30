import { getOperationName, stringifyVariables, type Operation } from '@urql/core';

import type { ListScope } from '../shared/list-scope';

export const LIST_OPERATION = 'fetchUserCards';

export const CURSOR_KEY = 'after';
const UNJUDGEABLE_FILTERS = ['quantity', 'label', 'color', 'author', 'character', 'entity', 'locked', 'audio', 'wants', 'bookmark'];

export type Variables = Record<string, unknown>;

export interface ReceivedCard {
  modifier?: number;
  card?: { rank?: string; animated?: boolean; explicit?: boolean };
}

export type Verdict = 'match' | 'exclude' | 'unknown';

interface ListFilter {
  include?: unknown[];
  exclude?: unknown[];
}

export const withoutCursor = (variables: Variables): Variables => Object.fromEntries(Object.entries(variables).filter(([key]) => key !== CURSOR_KEY));

export const familyIdOf = (variables: Variables): string => stringifyVariables(withoutCursor(variables));

export function listVariablesOf(operation: Operation): Variables | null {
  if (operation.kind !== 'query' || getOperationName(operation.query) !== LIST_OPERATION) return null;
  const variables: unknown = operation.variables;
  return variables && typeof variables === 'object' ? (variables as Variables) : null;
}

export const cursorOf = (variables: Variables): string | null => {
  const cursor = variables[CURSOR_KEY];
  return typeof cursor === 'string' && cursor !== '' ? cursor : null;
};

const asFilter = (candidate: unknown): ListFilter | null => (candidate && typeof candidate === 'object' ? candidate : null);

const outside = (filter: ListFilter | null, candidate: unknown): boolean => {
  if (!filter) return false;
  if (filter.exclude?.includes(candidate)) return true;
  return Boolean(filter.include?.length) && !filter.include?.includes(candidate);
};

export const isEmptyFilter = (candidate: unknown): boolean =>
  candidate == null || (typeof candidate === 'object' && Object.values(candidate).every((part) => part == null || (Array.isArray(part) && part.length === 0)));

const animatedExcludes = (wanted: unknown, actual: boolean | undefined): boolean =>
  (wanted === false && actual === true) || (wanted === true && actual !== true);

const explicitExcludes = (wanted: unknown, actual: boolean | undefined): boolean =>
  (wanted === false && actual === true) || (wanted === true && actual === false);

export function matchesFilters(filters: Variables, entry: ReceivedCard): Verdict {
  const card = entry.card;
  if (typeof card?.rank !== 'string') return 'unknown';
  if (outside(asFilter(filters.rank), card.rank) || outside(asFilter(filters.modifier), entry.modifier)) return 'exclude';
  if (animatedExcludes(filters.animated, card.animated) || explicitExcludes(filters.explicit, card.explicit)) return 'exclude';
  return UNJUDGEABLE_FILTERS.some((name) => !isEmptyFilter(filters[name])) ? 'unknown' : 'match';
}

export function listScopeOf(variables: Variables): ListScope | null {
  const modifier = asFilter(variables.modifier);
  if (Array.isArray(modifier?.include)) return 'grid';
  return Array.isArray(modifier?.exclude) ? 'picker' : null;
}
