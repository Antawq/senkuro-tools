import { findPosterAction, syncPosterButton, type PosterButtonHost } from '@/utils/poster/poster-button';
import { DEFAULT_CHOICES, loadPosterChoices, savePosterChoices, type PosterChoices } from '@/utils/poster/poster-choices';
import { closeStalePosterDialogs, openPosterDialog } from '@/utils/poster/poster-dialog';
import { createPosterDialogHost } from '@/utils/poster/poster-host';
import { fetchProfileUser } from '@/utils/profile/profile-cards';
import { createSelection } from '@/utils/selection/selection';
import { createFrameWait } from '@/utils/shared/frame-wait';
import type { PageFeature, PageInputs } from '@/utils/shared/page-loop';
import { keptRowsSignal } from '@/utils/shared/selection-signal';
import { USER_CARD_FILTERS } from '@/utils/shared/site-places';
import type { CardLists } from './card-lists';
import type { PageHost } from './page-host';

const fetchNickname = async (slug: string, signal?: AbortSignal): Promise<string | null> => (await fetchProfileUser(slug, undefined, signal))?.name ?? null;

export function installSelection({ ctx, isTouch, nextFrame, schedule }: PageHost, { readFoundKeys }: CardLists): PageFeature[] {
  let inputs: PageInputs | null = null;
  let choices: PosterChoices = DEFAULT_CHOICES;
  const saveChoices = (chosen: PosterChoices): void => {
    choices = chosen;
    void savePosterChoices(chosen);
  };
  void loadPosterChoices().then((stored) => {
    choices = stored;
  });
  const posterHost: PosterButtonHost = {
    readCards: () => selection.readCards(),
    isPicking: () => selection.isPicking(),
    setPicking: (isPicking) => selection.setPicking(isPicking),
    openDialog: (cards, profileSlug) => {
      if (inputs)
        openPosterDialog(
          cards,
          profileSlug,
          createPosterDialogHost({
            pageDocument: document,
            database: inputs.database,
            settings: inputs.settings,
            choices,
            saveChoices,
            fetchNickname,
            nextFrame,
            isTouch,
          })
        );
    },
  };
  const selection = createSelection(document, {
    schedule,
    findPosterAction: () => findPosterAction(document, posterHost),
    readFoundKeys,
    runAfter: (run, delayMs) => void ctx.setTimeout(run, delayMs),
    wait: createFrameWait(nextFrame),
  });
  ctx.addEventListener(document, keptRowsSignal.name, selection.handleKeptRows);
  ctx.addEventListener(document, 'click', selection.handleClick, { capture: true });
  ctx.addEventListener(window, 'wxt:locationchange', () => {
    selection.leave();
    closeStalePosterDialogs(document);
  });
  ctx.onInvalidated(selection.dispose);
  return [
    { name: 'card selection', place: USER_CARD_FILTERS, sync: selection.sync },
    {
      name: 'card poster',
      place: USER_CARD_FILTERS,
      sync: ({ database, names, packs, settings }) => {
        inputs = { database, names, packs, settings };
        syncPosterButton(document, posterHost);
      },
    },
  ];
}
