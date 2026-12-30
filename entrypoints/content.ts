import '@/assets/tokens.css';
import '@/assets/search.css';
import '@/assets/price-badges.css';
import '@/assets/sort.css';
import '@/assets/profile-badge.css';
import '@/assets/shard-switch.css';
import '@/assets/paging-sentinel.css';
import '@/assets/toolbar-panel.css';
import '@/assets/lock-filter.css';
import '@/assets/modal-search.css';
import '@/assets/modal-filters.css';
import '@/assets/site-fixes.css';
import '@/assets/token-bar.css';
import '@/assets/trade-summary.css';
import '@/assets/trade-meta.css';
import '@/assets/poster.css';
import '@/assets/catalog.css';
import { defineContentScript } from '#imports';

import { APP_MOUNTED_EVENT, isAppMounted } from '@/utils/shared/app-mounted';
import { CARD_LINK } from '@/utils/shared/cards';
import { loadDatabase } from '@/utils/shared/database';
import { createFilterMemory, type PlaceMemory } from '@/utils/shared/filter-memory';
import { createFrameWait } from '@/utils/shared/frame-wait';
import { SENKURO_MATCHES } from '@/utils/shared/hosts';
import { whenDocumentReady } from '@/utils/shared/document-ready';
import { watchEarlyCards } from '@/utils/badges/early-cards';
import { createPriceBadges } from '@/utils/badges/price-badges';
import { syncPosterButton, type PosterButtonHost } from '@/utils/poster/poster-button';
import { closeStalePosterDialogs, openPosterDialog } from '@/utils/poster/poster-dialog';
import { createPosterDialogHost } from '@/utils/poster/poster-host';
import { createCardSearchHost, syncCardCatalogSearch } from '@/utils/catalog/card-catalog-search';
import { syncCatalogReset } from '@/utils/catalog/catalog-reset';
import { failInventorySearch, syncInventorySearch } from '@/utils/profile/inventory-search';
import { syncRefreshButton, type RefreshHost } from '@/utils/profile/inventory-refresh';
import {
  abortProfileLoading,
  forgetProfileBadge,
  handleOutsideClick,
  NICKNAME_PLACES,
  removeProfileBadge,
  updateProfileBadge,
} from '@/utils/profile/profile-dom';
import { fetchProfileUser } from '@/utils/profile/profile-cards';
import { createSearchKeys } from '@/utils/search/search-keys';
import { searchSignal } from '@/utils/search/search-event';
import { createSearchSignals } from '@/utils/search/search-signal';
import { createSearchView } from '@/utils/search/search-view';
import { canFilterLists } from '@/utils/shared/list-filters';
import { LIST_SCOPES } from '@/utils/shared/list-scope';
import { createPageLoop } from '@/utils/shared/page-loop';
import { listOrderSignal, listRowsSignal, listStateSignal, listViewSignal } from '@/utils/shared/list-signal';
import { isGuardReady, requestInventoryRefresh } from '@/utils/shared/refresh-signal';
import type { ListSearch } from '@/utils/shared/search-field';
import { loadSettings, watchSettings } from '@/utils/shared/settings';
import { CATALOG, LIST_TOOLBARS, TRADE_WINDOW, USER_CARD_FILTERS } from '@/utils/shared/site-places';
import { closeToolbarPanels } from '@/utils/shared/toolbar-panel';
import { TOOLBAR } from '@/utils/shared/trade-modal';
import { createMemoryCapture } from '@/utils/lists/memory-capture';
import { createMemoryRestore } from '@/utils/lists/memory-restore';
import { memoryPlaceOf } from '@/utils/lists/list-places';
import { createListController } from '@/utils/lists/list-controller';
import { createTokenBar } from '@/utils/token/token-bar';
import { createModalFilters } from '@/utils/trades/modal-filters';
import { syncModalRefreshButtons, type ModalRefreshHost } from '@/utils/trades/modal-refresh';
import { createShardSwitches } from '@/utils/trades/shard-switch';
import { createTradeStore, listenForTrades } from '@/utils/trades/trade-capture';
import { TRADE_PLACES } from '@/utils/trades/trade-dom';
import { updateTradeSummaries } from '@/utils/trades/trade-summary';

const applySummaryFontSize = (size: number) => document.documentElement.style.setProperty('--senkuro-summary-font-size', `${size}px`);

export default defineContentScript({
  matches: SENKURO_MATCHES,
  runAt: 'document_start',
  async main(ctx) {
    const touch = navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
    const badges = createPriceBadges({ touch });
    const [savedSettings, database] = await Promise.all([loadSettings(), loadDatabase()]);
    let settings = savedSettings;
    const stopEarlyCards = watchEarlyCards(document, (cards) => badges.update(database, settings, cards));
    await whenDocumentReady(document);
    stopEarlyCards();
    if (ctx.isInvalid) return;
    applySummaryFontSize(settings.summaryFontSize);
    const tradeStore = createTradeStore();
    const tokenBar = createTokenBar(ctx);

    const nextFrame = (run: () => void) => {
      if (ctx.isInvalid) return;
      ctx.requestAnimationFrame(run);
    };
    const inventoryRefresh: RefreshHost = {
      isReady: () => isGuardReady(document),
      refresh: () => requestInventoryRefresh(document, 'grid'),
      forget: forgetProfileBadge,
      reload: () => window.location.reload(),
      redraw: () => page.schedule(),
    };
    const posterButtonHost: PosterButtonHost = {
      openDialog: (cards, profileSlug) =>
        openPosterDialog(
          cards,
          profileSlug,
          createPosterDialogHost({
            pageDocument: document,
            database,
            settings,
            fetchNickname: (slug, signal) => fetchProfileUser(slug, undefined, signal).then((user) => user?.name ?? null),
            nextFrame,
            isTouch: touch,
          })
        ),
    };
    const cardSearchHost = createCardSearchHost(document);
    const filterMemory = createFilterMemory();
    const memoryCapture = createMemoryCapture(document, filterMemory, { nextFrame });
    const rememberOnToolbar = (toolbar: Element | null, patch: Partial<PlaceMemory>) => {
      if (!toolbar) return;
      memoryCapture.touch(toolbar);
      const place = memoryPlaceOf(toolbar);
      if (place) filterMemory.update(place, patch);
    };
    const listControllers = LIST_SCOPES.map((scope) =>
      createListController(document, scope, {
        setView: (isOn, sort) => void document.dispatchEvent(new CustomEvent(listViewSignal.name, { detail: listViewSignal.encode({ scope, isOn, sort }) })),
        sendOrder: (order) => void document.dispatchEvent(new CustomEvent(listOrderSignal.name, { detail: listOrderSignal.encode({ scope, ...order }) })),
        runAfter: (run, delayMs) => void ctx.setTimeout(run, delayMs),
        schedule: () => page.schedule(),
        rememberRange: (toolbar, range) => rememberOnToolbar(toolbar, { range }),
        searchFailed: (toolbar) => {
          failInventorySearch(toolbar);
          modalFilters.failSearch(toolbar);
        },
      })
    );
    const listSearch: ListSearch = {
      search: (toolbar, query) => listControllers.forEach((listController) => listController.applySearch(toolbar, query)),
      enter: (toolbar) => listControllers.forEach((listController) => listController.enterSearch(toolbar)),
      leave: (toolbar) => listControllers.forEach((listController) => listController.leaveSearch(toolbar)),
    };
    const shardSwitches = createShardSwitches((modal, shardView) => {
      rememberOnToolbar(modal.querySelector(TOOLBAR), { shardView });
      page.schedule();
    });
    const modalFilters = createModalFilters({
      listSearch,
      onLockChange: (toolbar, lock) => rememberOnToolbar(toolbar, { lock }),
    });
    const memoryRestore = createMemoryRestore(document, filterMemory, {
      isReady: () => isAppMounted(document),
      hasTouched: memoryCapture.hasTouched,
      wait: createFrameWait(nextFrame),
      restoreOwn: (toolbar, saved) => {
        for (const listController of listControllers) {
          if (saved.sort === 'price') listController.applyPriceSort(toolbar);
          if (saved.range !== null && canFilterLists(document)) listController.applyRange(toolbar, saved.range);
        }
        if (saved.shardView !== null) shardSwitches.applyView(toolbar, saved.shardView);
        if (saved.lock !== null) modalFilters.applyLock(toolbar, saved.lock);
      },
    });
    const modalRefresh: ModalRefreshHost = {
      isReady: () => isGuardReady(document),
      refresh: () => requestInventoryRefresh(document, 'picker'),
    };

    const page = createPageLoop(
      [
        { name: 'price badges', place: CARD_LINK, sync: ({ cards }) => badges.update(database, settings, cards) },
        { name: 'trade totals', place: TRADE_PLACES, sync: () => updateTradeSummaries(database, settings, tradeStore) },
        { name: 'profile value', place: NICKNAME_PLACES, sync: () => updateProfileBadge({ db: database, valuation: settings, redraw: () => page.schedule() }) },
        { name: 'inventory refresh', place: USER_CARD_FILTERS, sync: () => syncRefreshButton(inventoryRefresh) },
        { name: 'filter memory', place: LIST_TOOLBARS, sync: memoryRestore.sync },
        { name: 'price sort', place: LIST_TOOLBARS, sync: () => listControllers.forEach((listController) => listController.sync(database, settings)) },
        { name: 'poster', place: USER_CARD_FILTERS, sync: () => syncPosterButton(document, posterButtonHost) },
        { name: 'inventory search', place: LIST_TOOLBARS, sync: () => syncInventorySearch(document, listSearch) },
        { name: 'shard switch', place: TRADE_WINDOW, sync: shardSwitches.sync },
        { name: 'modal filters', place: TRADE_WINDOW, sync: modalFilters.sync },
        { name: 'modal refresh', place: TRADE_WINDOW, sync: () => syncModalRefreshButtons(modalRefresh) },
        { name: 'catalog reset', place: CATALOG, sync: () => syncCatalogReset(document) },
        { name: 'card catalog search', place: CATALOG, sync: () => syncCardCatalogSearch(document, database, cardSearchHost) },
      ],
      { root: document.body, nextFrame, readInputs: () => ({ database, settings }) }
    );
    ctx.onInvalidated(page.stop);

    ctx.onInvalidated(
      watchSettings(settings, (next, key) => {
        settings = next;
        if (key === 'showToken') {
          void tokenBar.sync(next.showToken);
          return;
        }
        if (key === 'summaryFontSize') {
          applySummaryFontSize(next.summaryFontSize);
          return;
        }
        badges.reset();
        page.syncAll();
      })
    );

    const searchSignals = createSearchSignals();
    const searchHost = {
      runAfter: (run: () => void, delayMs: number) => void ctx.setTimeout(run, delayMs),
      isContextValid: () => !ctx.isInvalid,
      signals: searchSignals,
    };
    const searchKeys = createSearchKeys(document, searchHost);
    const searchView = createSearchView(document, searchHost);
    ctx.addEventListener(document, searchSignal.name, searchSignals.handleEvent);
    ctx.onInvalidated(searchKeys.dispose);
    ctx.onInvalidated(searchView.dispose);
    ctx.addEventListener(document, 'focusin', searchView.syncView, { capture: true });
    ctx.addEventListener(document, 'input', searchView.syncView, { capture: true });
    ctx.addEventListener(document, 'click', searchView.handleClick, { capture: true });
    ctx.addEventListener(document, 'click', memoryCapture.handleClick, { capture: true });
    ctx.addEventListener(document, 'pointerdown', (event) => closeToolbarPanels(document, event.target), { capture: true });
    for (const listController of listControllers) {
      ctx.addEventListener(document, 'click', listController.handleClick, { capture: true });
      ctx.addEventListener(document, listStateSignal.name, listController.handleState);
      ctx.addEventListener(document, listRowsSignal.name, listController.handleRows);
    }
    ctx.addEventListener(document, 'keydown', searchKeys.handleKeydown, { capture: true });
    ctx.addEventListener(document, 'input', searchKeys.handleInput, { capture: true });

    ctx.addEventListener(window, 'wxt:locationchange', () => {
      badges.resetPage();
      removeProfileBadge();
      closeStalePosterDialogs(document);
      page.syncAll();
    });

    ctx.addEventListener(document, APP_MOUNTED_EVENT, page.syncAll);
    ctx.addEventListener(document, 'click', handleOutsideClick);
    ctx.onInvalidated(() => abortProfileLoading());

    listenForTrades(tradeStore, page.schedule, ctx.signal);
    void tokenBar.sync(settings.showToken);
    void filterMemory.load().then(page.schedule);
    page.syncAll();
  },
});
