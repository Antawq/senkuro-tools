import type { Operation, OperationResult } from '@urql/core';

import type { ListScope } from '../shared/list-scope';
import type { ListOrder, ListRows, ListState, ViewSort } from '../shared/list-signal';
import type { Row } from './list-crawl';
import { listScopeOf } from './list-families';
import { createListView, createViewCounters, type PageAnswer, type ListView, type ViewHost } from './list-view';

export interface ViewsHost extends Omit<ViewHost, 'publishState' | 'publishRows'> {
  publishState: (scope: ListScope, state: ListState) => void;
  publishRows: (scope: ListScope, rows: ListRows) => void;
}

export interface ListViews {
  watch: (operation: Operation) => void;
  answer: (operation: Operation) => PageAnswer | null;
  readServed: (operation: Operation) => Row[];
  forwarded: (operation: Operation) => Operation;
  start: (scope: ListScope, sort: ViewSort) => void;
  stop: (scope: ListScope) => void;
  restart: (scope: ListScope) => void;
  receiveOrder: (scope: ListScope, order: ListOrder) => void;
  handleMutation: (result: OperationResult) => void;
}

type ViewsByScope = Record<ListScope, ListView>;

const scopedHost = (host: ViewsHost, scope: ListScope): ViewHost => ({
  ...host,
  publishState: (state) => host.publishState(scope, state),
  publishRows: (rows) => host.publishRows(scope, rows),
});

function createViewsByScope(host: ViewsHost): ViewsByScope {
  const counters = createViewCounters();
  const viewFor = (scope: ListScope): ListView => createListView(scopedHost(host, scope), { scope, counters });
  return { grid: viewFor('grid'), picker: viewFor('picker') };
}

function viewOf(views: ViewsByScope, operation: Operation): ListView | null {
  const scope = listScopeOf(operation.variables ?? {});
  return scope ? views[scope] : null;
}

export function createListViews(host: ViewsHost): ListViews {
  const views = createViewsByScope(host);
  return {
    watch: (operation) => viewOf(views, operation)?.watch(operation),
    answer: (operation) => viewOf(views, operation)?.answer(operation) ?? null,
    readServed: (operation) => viewOf(views, operation)?.readServed(operation) ?? [],
    forwarded: (operation) => viewOf(views, operation)?.forwarded(operation) ?? operation,
    start: (scope, sort) => views[scope].start(sort),
    stop: (scope) => views[scope].stop(),
    restart: (scope) => views[scope].restart(),
    receiveOrder: (scope, order) => views[scope].receiveOrder(order),
    handleMutation: (result) => Object.values(views).forEach((view) => view.handleMutation(result)),
  };
}
