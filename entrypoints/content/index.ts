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
import '@/assets/suggestions.css';
import '@/assets/site-fixes.css';
import '@/assets/token-bar.css';
import '@/assets/trade-summary.css';
import '@/assets/trade-meta.css';
import '@/assets/selection.css';
import '@/assets/poster.css';
import '@/assets/catalog.css';
import { defineContentScript } from '#imports';
import priceTable from 'virtual:card-prices';

import { watchEarlyCards } from '@/utils/badges/early-cards';
import { createPriceBadges, type PriceBadges } from '@/utils/badges/price-badges';
import { APP_MOUNTED_EVENT } from '@/utils/shared/app-mounted';
import { CARD_LINK } from '@/utils/shared/cards';
import { loadNames } from '@/utils/shared/card-names';
import { createDatabase } from '@/utils/shared/card-tables';
import { whenDocumentReady } from '@/utils/shared/document-ready';
import { SENKURO_MATCHES } from '@/utils/shared/hosts';
import { fetchCardPacks, type PackBook } from '@/utils/shared/card-packs';
import { createLateSource } from '@/utils/shared/late-source';
import { createNameSource } from '@/utils/shared/name-source';
import { createPageLoop, type PageLoop } from '@/utils/shared/page-loop';
import { loadSettings, watchSettings, type SettingKey, type Settings } from '@/utils/shared/settings';
import { createTokenBar } from '@/utils/token/token-bar';
import { installCardLists } from './card-lists';
import { createCatalogFeatures } from './catalogs';
import type { PageHost } from './page-host';
import { installProfile } from './profile';
import { installSelection } from './selection';
import { installSiteSearch } from './site-search';
import { installTradeTotals } from './trade-totals';

const applySummaryFontSize = ({ summaryFontSize }: Settings): void =>
  document.documentElement.style.setProperty('--senkuro-summary-font-size', `${summaryFontSize}px`);

const isTouchDevice = (): boolean => navigator.maxTouchPoints > 0 || 'ontouchstart' in window;

function createSettingHandlers({ ctx }: PageHost, badges: PriceBadges, page: PageLoop) {
  const tokenBar = createTokenBar(ctx);
  const showToken = ({ showToken: isShown }: Settings): void => void tokenBar.sync(isShown);
  const redrawPage = (): void => {
    badges.reset();
    page.syncAll();
  };
  const handlers: Partial<Record<SettingKey, (settings: Settings) => void>> = { showToken, summaryFontSize: applySummaryFontSize };
  return { showToken, handle: (settings: Settings, key: SettingKey) => (handlers[key] ?? redrawPage)(settings) };
}

export default defineContentScript({
  matches: SENKURO_MATCHES,
  runAt: 'document_start',
  async main(ctx) {
    const isTouch = isTouchDevice();
    let syncPage: (() => void) | null = null;
    const names = createNameSource(loadNames, () => syncPage?.());
    const packs = createLateSource<PackBook>(fetchCardPacks, [], () => syncPage?.());
    const badges = createPriceBadges({ touch: isTouch, findName: names.find });
    const database = createDatabase(priceTable);
    let settings = await loadSettings();
    const drawBadges = (cards: HTMLAnchorElement[]): void => badges.update(database, settings, cards);
    const stopEarlyCards = watchEarlyCards(document, drawBadges);
    await whenDocumentReady(document);
    stopEarlyCards();
    if (ctx.isInvalid) return;

    const nextFrame = (run: () => void): void => {
      if (!ctx.isInvalid) ctx.requestAnimationFrame(run);
    };
    const readBooks = () => ({ names: names.read(), packs: packs.read() });
    const page = createPageLoop({ root: document.body, nextFrame, readInputs: () => ({ database, ...readBooks(), settings }) });
    const host: PageHost = { ctx, isTouch, nextFrame, schedule: page.schedule, readBooks, requestNames: names.request, requestPacks: packs.request };
    const lists = installCardLists(host);
    page.start([
      { name: 'price badges', place: CARD_LINK, sync: ({ cards }) => drawBadges(cards) },
      installTradeTotals(host),
      ...installProfile(host),
      ...lists.features,
      ...installSelection(host, lists),
      ...createCatalogFeatures(host),
    ]);
    const settingHandlers = createSettingHandlers(host, badges, page);
    installSiteSearch(host);
    ctx.onInvalidated(page.stop);
    ctx.onInvalidated(() => (syncPage = null));
    ctx.onInvalidated(
      watchSettings(settings, (next, key) => {
        settings = next;
        settingHandlers.handle(next, key);
      })
    );
    ctx.addEventListener(window, 'wxt:locationchange', () => {
      badges.resetPage();
      page.syncAll();
    });
    ctx.addEventListener(document, APP_MOUNTED_EVENT, page.syncAll);

    applySummaryFontSize(settings);
    settingHandlers.showToken(settings);
    syncPage = page.syncAll;
    page.syncAll();
  },
});
