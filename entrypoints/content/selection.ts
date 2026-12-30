import { findPosterAction, syncPosterButton, type PosterButtonHost } from '@/utils/poster/poster-button';
import { closeStalePosterDialogs, openPosterDialog } from '@/utils/poster/poster-dialog';
import { createPosterDialogHost } from '@/utils/poster/poster-host';
import { fetchProfileUser } from '@/utils/profile/profile-cards';
import { createSelection } from '@/utils/selection/selection';
import type { PageFeature, PageInputs } from '@/utils/shared/page-loop';
import { keptRowsSignal } from '@/utils/shared/selection-signal';
import { USER_CARD_FILTERS } from '@/utils/shared/site-places';
import type { PageHost } from './page-host';

const fetchNickname = async (slug: string, signal?: AbortSignal): Promise<string | null> => (await fetchProfileUser(slug, undefined, signal))?.name ?? null;

export function installSelection({ ctx, isTouch, nextFrame, schedule }: PageHost): PageFeature[] {
  let inputs: PageInputs | null = null;
  const posterHost: PosterButtonHost = {
    readCards: () => selection.readCards(),
    openDialog: (cards, profileSlug) => {
      if (inputs) openPosterDialog(cards, profileSlug, createPosterDialogHost({ pageDocument: document, ...inputs, fetchNickname, nextFrame, isTouch }));
    },
  };
  const selection = createSelection(document, { schedule, findPosterAction: () => findPosterAction(document, posterHost) });
  ctx.addEventListener(document, keptRowsSignal.name, selection.handleKeptRows);
  ctx.addEventListener(document, 'click', selection.handleClick, { capture: true });
  ctx.addEventListener(window, 'wxt:locationchange', () => closeStalePosterDialogs(document));
  ctx.onInvalidated(selection.dispose);
  return [
    { name: 'card selection', place: USER_CARD_FILTERS, sync: selection.sync },
    {
      name: 'card poster',
      place: USER_CARD_FILTERS,
      sync: ({ database, settings }) => {
        inputs = { database, settings };
        syncPosterButton(document, posterHost);
      },
    },
  ];
}
