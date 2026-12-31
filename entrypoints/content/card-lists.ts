import { failInventorySearch, syncInventorySearch } from '@/utils/profile/inventory-search';
import { createListController } from '@/utils/lists/list-controller';
import { memoryPlaceOf } from '@/utils/lists/list-places';
import { createMemoryCapture } from '@/utils/lists/memory-capture';
import { createMemoryRestore } from '@/utils/lists/memory-restore';
import { isAppMounted } from '@/utils/shared/app-mounted';
import { createFilterMemory, type FilterMemory, type PlaceMemory } from '@/utils/shared/filter-memory';
import { createFrameWait } from '@/utils/shared/frame-wait';
import { canFilterLists, type ChangeList } from '@/utils/shared/list-filters';
import { LIST_SCOPES } from '@/utils/shared/list-scope';
import { listOrderSignal, listRowsSignal, listStateSignal, listViewSignal } from '@/utils/shared/list-signal';
import type { PageFeature } from '@/utils/shared/page-loop';
import { isGuardReady, requestInventoryRefresh } from '@/utils/shared/refresh-signal';
import { LIST_TOOLBARS, TRADE_WINDOW } from '@/utils/shared/site-places';
import { closeToolbarPanels } from '@/utils/shared/toolbar-panel';
import { createModalFilters } from '@/utils/trades/modal-filters';
import { syncModalRefreshButtons, type ModalRefreshHost } from '@/utils/trades/modal-refresh';
import type { PageHost } from './page-host';

const send = (name: string, detail: string): void => void document.dispatchEvent(new CustomEvent(name, { detail }));

type RememberOnToolbar = (toolbar: Element, patch: Partial<PlaceMemory>) => void;

const windowRefresh: ModalRefreshHost = {
  isReady: () => isGuardReady(document),
  refresh: () => requestInventoryRefresh(document, 'picker'),
};

function createControllers({ ctx, schedule }: PageHost, remember: RememberOnToolbar, filtersFailed: (toolbar: Element) => void) {
  return LIST_SCOPES.map((scope) =>
    createListController(document, scope, {
      setView: (isOn, sort) => send(listViewSignal.name, listViewSignal.encode({ scope, isOn, sort })),
      sendOrder: (order) => send(listOrderSignal.name, listOrderSignal.encode({ scope, ...order })),
      runAfter: (run, delayMs) => void ctx.setTimeout(run, delayMs),
      schedule,
      rememberRange: (toolbar, range) => remember(toolbar, { range }),
      filtersFailed,
    })
  );
}

function rememberWith(memory: FilterMemory, touch: (toolbar: Element) => void): RememberOnToolbar {
  return (toolbar, patch) => {
    touch(toolbar);
    const place = memoryPlaceOf(toolbar);
    if (place) memory.update(place, patch);
  };
}

export function installCardLists(host: PageHost): PageFeature[] {
  const { ctx, nextFrame, schedule } = host;
  const memory = createFilterMemory();
  const memoryCapture = createMemoryCapture(document, memory, { nextFrame });
  const remember = rememberWith(memory, memoryCapture.touch);
  const controllers = createControllers(host, remember, (toolbar) => {
    failInventorySearch(toolbar);
    windowFilters.fail(toolbar);
  });
  const changeList: ChangeList = (toolbar, change) => {
    if (change.isSearchEntered || change.search) host.requestNames();
    controllers.forEach((controller) => controller.change(toolbar, change));
  };
  const windowFilters = createModalFilters({
    changeList,
    onChoose: (toolbar, { lock, shards }) => remember(toolbar, { ...(lock && { lock }), ...(shards && { shardView: shards }) }),
  });
  const memoryRestore = createMemoryRestore(document, memory, {
    isReady: () => isAppMounted(document),
    hasTouched: memoryCapture.hasTouched,
    wait: createFrameWait(nextFrame),
    restoreOwn: (toolbar, { sort, range, lock, shardView }) => {
      if (sort === 'price') controllers.forEach((controller) => controller.sortByPrice(toolbar));
      if (range !== null && canFilterLists(document)) changeList(toolbar, { range });
      if (lock !== null || shardView !== null) windowFilters.restore(toolbar, { lock: lock ?? 'all', shards: shardView ?? 'all' });
    },
  });

  ctx.addEventListener(document, 'click', memoryCapture.handleClick, { capture: true });
  ctx.addEventListener(document, 'pointerdown', (event) => closeToolbarPanels(document, event.target), { capture: true });
  for (const controller of controllers) {
    ctx.addEventListener(document, 'click', controller.handleClick, { capture: true });
    ctx.addEventListener(document, listStateSignal.name, controller.handleState);
    ctx.addEventListener(document, listRowsSignal.name, controller.handleRows);
  }
  void memory.load().then(schedule);

  return [
    { name: 'filter memory', place: LIST_TOOLBARS, sync: memoryRestore.sync },
    { name: 'window filters', place: TRADE_WINDOW, sync: windowFilters.sync },
    { name: 'inventory search', place: LIST_TOOLBARS, sync: () => syncInventorySearch(document, changeList) },
    {
      name: 'card lists',
      place: LIST_TOOLBARS,
      sync: ({ database, names, settings: { commission } }) => controllers.forEach((controller) => controller.sync({ database, names, commission })),
    },
    { name: 'window refresh', place: TRADE_WINDOW, sync: () => syncModalRefreshButtons(windowRefresh) },
  ];
}
