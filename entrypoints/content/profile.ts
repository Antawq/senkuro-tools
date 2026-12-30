import { closeStalePosterDialogs, openPosterDialog } from '@/utils/poster/poster-dialog';
import { syncPosterButton, type PosterButtonHost } from '@/utils/poster/poster-button';
import { createPosterDialogHost } from '@/utils/poster/poster-host';
import { syncRefreshButton, type RefreshHost } from '@/utils/profile/inventory-refresh';
import { fetchProfileUser } from '@/utils/profile/profile-cards';
import {
  abortProfileLoading,
  forgetProfileBadge,
  handleOutsideClick,
  NICKNAME_PLACES,
  removeProfileBadge,
  updateProfileBadge,
} from '@/utils/profile/profile-dom';
import type { PageFeature, PageInputs } from '@/utils/shared/page-loop';
import { isGuardReady, requestInventoryRefresh } from '@/utils/shared/refresh-signal';
import { USER_CARD_FILTERS } from '@/utils/shared/site-places';
import type { PageHost } from './page-host';

const fetchNickname = async (slug: string, signal?: AbortSignal): Promise<string | null> => (await fetchProfileUser(slug, undefined, signal))?.name ?? null;

function createPosterFeature({ nextFrame, isTouch }: PageHost): PageFeature {
  let inputs: PageInputs | null = null;
  const openDialog: PosterButtonHost['openDialog'] = (cards, profileSlug) => {
    if (inputs) openPosterDialog(cards, profileSlug, createPosterDialogHost({ pageDocument: document, ...inputs, fetchNickname, nextFrame, isTouch }));
  };
  return {
    name: 'card poster',
    place: USER_CARD_FILTERS,
    sync: ({ database, settings }) => {
      inputs = { database, settings };
      syncPosterButton(document, { openDialog });
    },
  };
}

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
  ctx.addEventListener(window, 'wxt:locationchange', () => {
    removeProfileBadge();
    closeStalePosterDialogs(document);
  });
  ctx.onInvalidated(() => abortProfileLoading());
  return [
    {
      name: 'profile value',
      place: NICKNAME_PLACES,
      sync: ({ database, settings }) => updateProfileBadge({ db: database, valuation: settings, redraw: schedule }),
    },
    { name: 'inventory refresh', place: USER_CARD_FILTERS, sync: () => syncRefreshButton(inventoryRefresh) },
    createPosterFeature(host),
  ];
}
