import { syncRefreshButton, type RefreshHost } from '@/utils/profile/inventory-refresh';
import { createProfileChip, NICKNAME_PLACES } from '@/utils/profile/profile-chip';
import type { PageFeature } from '@/utils/shared/page-loop';
import { isGuardReady, requestInventoryRefresh } from '@/utils/shared/refresh-signal';
import { USER_CARD_FILTERS } from '@/utils/shared/site-places';
import type { PageHost } from './page-host';

export function installProfile(host: PageHost): PageFeature[] {
  const { ctx } = host;
  const chip = createProfileChip();
  const inventoryRefresh: RefreshHost = {
    isReady: () => isGuardReady(document),
    refresh: () => requestInventoryRefresh(document, 'grid'),
    outdate: chip.outdate,
    reload: () => window.location.reload(),
  };
  ctx.addEventListener(document, 'click', chip.closeOutside);
  ctx.addEventListener(window, 'wxt:locationchange', chip.leave);
  ctx.onInvalidated(chip.stop);
  return [
    { name: 'profile value', place: NICKNAME_PLACES, sync: ({ database, settings }) => chip.sync({ database, valuation: settings }) },
    { name: 'inventory refresh', place: USER_CARD_FILTERS, sync: () => syncRefreshButton(inventoryRefresh) },
  ];
}
