import { isAppMounted } from '../shared/app-mounted';
import { SITE_ICON_BUTTON, element } from '../shared/dom';
import { USER_CARD_FILTERS } from '../shared/site-places';
import { posterIcon } from '../shared/svg';
import { createToolbarControls, type ToolbarControl } from '../shared/toolbar-controls';
import { createPanelShell, setPanelOpen } from '../shared/toolbar-panel';
import type { CardRef } from '../shared/trade-value';
import { cardsPageSlugOf } from '../shared/user-address';
import { canSelectCards, toPosterCards, type SelectedCard } from './poster-cards';

export const POSTER_BUTTON_TEXT = {
  label: 'Постер',
  howToSelect: 'Зажмите карту или выберите «Выделить всё» в меню «...»',
} as const;

export const POSTER_CONTROL_CLASS = 'senkutools-poster__control';

const TRIGGER_CLASS = 'senkutools-poster__trigger';
const PANEL_CLASS = 'senkutools-poster__panel';
const HINT_CLASS = 'senkutools-poster__hint';
const SITE_APPLIED = 'button--chip';
const SITE_MENU = 'dropdown-menu dropdown-menu--md';
const ICON_SIZE_PX = 20;

export interface PosterButtonHost {
  readCards: () => readonly CardRef[];
  openDialog: (cards: readonly SelectedCard[], profileSlug: string) => void;
}

interface PosterControl extends ToolbarControl {
  trigger: HTMLButtonElement;
  panel: HTMLElement;
  hint: HTMLElement;
}

const controls = createToolbarControls<PosterControl>();
let placedToolbar: Element | null = null;

function findPlace(pageDocument: Document): { toolbar: Element; slug: string } | null {
  const slug = cardsPageSlugOf(pageDocument.location.pathname);
  const toolbar = pageDocument.querySelector(USER_CARD_FILTERS);
  return slug !== null && toolbar !== null && canSelectCards(toolbar) && isAppMounted(pageDocument) ? { toolbar, slug } : null;
}

export function findPosterAction(pageDocument: Document, { readCards, openDialog }: PosterButtonHost): (() => void) | null {
  const place = findPlace(pageDocument);
  return place && (() => openDialog(toPosterCards(readCards()), place.slug));
}

function press({ panel, trigger, hint }: PosterControl, host: PosterButtonHost, pageDocument: Document): void {
  if (host.readCards().length > 0) {
    setPanelOpen(panel, trigger, false);
    findPosterAction(pageDocument, host)?.();
    return;
  }
  hint.textContent = POSTER_BUTTON_TEXT.howToSelect;
  setPanelOpen(panel, trigger, Boolean(panel.hidden));
}

function createControl(host: PosterButtonHost, pageDocument: Document): PosterControl {
  const wrapper = element('div', POSTER_CONTROL_CLASS);
  const trigger = element('button', `${SITE_ICON_BUTTON} ${TRIGGER_CLASS}`);
  trigger.type = 'button';
  trigger.title = POSTER_BUTTON_TEXT.label;
  trigger.setAttribute('aria-label', POSTER_BUTTON_TEXT.label);
  trigger.setAttribute('aria-expanded', 'false');
  const icon = posterIcon(ICON_SIZE_PX);
  icon.setAttribute('aria-hidden', 'true');
  trigger.append(icon);
  const hint = element('p', HINT_CLASS);
  const menu = element('div', SITE_MENU);
  menu.append(hint);
  const panel = createPanelShell(PANEL_CLASS, menu);
  wrapper.append(trigger, panel);
  const control: PosterControl = { wrapper, trigger, panel, hint };
  trigger.addEventListener('click', () => press(control, host, pageDocument));
  return control;
}

function removePlacedControl(): void {
  if (placedToolbar) controls.remove(placedToolbar);
  placedToolbar = null;
}

export function syncPosterButton(pageDocument: Document, host: PosterButtonHost): void {
  const place = findPlace(pageDocument);
  if (!place) return removePlacedControl();
  const { toolbar } = place;
  if (placedToolbar && placedToolbar !== toolbar) removePlacedControl();
  const control = controls.place(toolbar, () => createControl(host, pageDocument), []);
  for (const duplicate of toolbar.querySelectorAll<HTMLElement>(`:scope > .${POSTER_CONTROL_CLASS}`)) {
    if (duplicate !== control.wrapper) duplicate.remove();
  }
  placedToolbar = toolbar;
  control.trigger.classList.toggle(SITE_APPLIED, host.readCards().length > 0);
}
