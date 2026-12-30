import { syncRefreshButton, type RefreshHost } from '@/utils/profile/inventory-refresh';
import {
  abortProfileLoading,
  forgetProfileBadge,
  handleOutsideClick,
  NICKNAME_PLACES,
  removeProfileBadge,
  updateProfileBadge,
} from '@/utils/profile/profile-dom';
import type { PageFeature } from '@/utils/shared/page-loop';
import { isGuardReady, requestInventoryRefresh } from '@/utils/shared/refresh-signal';
import { USER_CARD_FILTERS } from '@/utils/shared/site-places';
import type { PageHost } from './page-host';

export function installProfile(host: PageHost): PageFeature[] {
  const { ctx, schedule } = host;
  const inventoryRefresh: RefreshHost = {
    isReady: () => isGuardReady(document),
    refresh: () => requestInventoryRefresh(document, 'grid'),
    forget: forgetProfileBadge,
    reload: () => window.location.reload(),
    redraw: schedule,
  };
  ctx.addEventListener(document, 'click', handleOutsideClick);
  ctx.addEventListener(window, 'wxt:locationchange', removeProfileBadge);
  ctx.onInvalidated(() => abortProfileLoading());
  return [
    {
      name: 'profile value',
      place: NICKNAME_PLACES,
      sync: ({ database, settings }) => updateProfileBadge({ db: database, valuation: settings, redraw: schedule }),
    },
    { name: 'inventory refresh', place: USER_CARD_FILTERS, sync: () => syncRefreshButton(inventoryRefresh) },
  ];
}
