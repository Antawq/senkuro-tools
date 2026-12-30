import { SITE_ICON_BUTTON, SITE_SEGMENT, SITE_SEGMENT_CONTENT, SITE_SEGMENT_INNER, SITE_TAB, SITE_TAB_ACTIVE, element, writeAttribute } from '../shared/dom';
import { closeIcon, doneIcon } from '../shared/svg';
import { HEADING_MAX_LENGTH, type PosterChoices } from './poster-choices';
import { PNG_EXTENSION, POSTER_FORMATS, POSTER_FORMAT_LABELS, type PosterFormat } from './poster-format';
import { createPager, syncPager, type PagerControls } from './poster-pager';

export const POSTER_TEXT = {
  title: 'Постер',
  imageAlt: 'Превью постера',
  heading: 'Заголовок',
  headingPlaceholder: 'Например: Меняю',
  nickname: 'Ник',
  quantity: 'Количество',
  prices: 'Цены',
  commission: 'С комиссией',
  veil: 'Скрыть 18+',
  share: 'Поделиться',
  download: 'Скачать',
  format: 'Формат файла',
  downloadAll: 'Скачать все страницы (ZIP)',
  copy: 'Копировать',
  close: 'Закрыть',
  previousPage: 'Предыдущая страница',
  nextPage: 'Следующая страница',
  loading: 'Загружаю карты',
  copied: 'Скопировано',
  copyFailed: 'Не удалось скопировать',
  shareFailed: 'Не удалось поделиться',
  total: 'Всего: ',
  copyTouchHint: 'Зажмите картинку выше, чтобы скопировать',
  artFailed: 'Не удалось получить картинки карт',
  renderFailed: 'Не удалось собрать картинку',
  archiveFailed: 'Не удалось собрать архив',
  nicknameFailed: 'Не удалось получить ник',
  nothingToDraw: 'Нет карт для постера',
  imagesFailed: (count: number): string => `Не загрузились картинки: ${count}`,
  position: (pageNumber: number, pageCount: number): string => `Страница ${pageNumber} из ${pageCount}`,
  archiving: (pageNumber: number, pageCount: number): string => `Собираю архив: ${pageNumber} из ${pageCount}`,
} as const;

export const DIALOG_CLASS = 'senkutools-poster';

const DOWNLOAD_BUTTON = 'button button--accent button--fluid button-size--lg';
const COPY_BUTTON = 'button button--secondary button--fluid button-size--lg';
const CLOSE_ICON_SIZE_PX = 20;
const CHECK_ICON_SIZE_PX = 16;
const FILE_NAME_UNSAFE = /[^a-z0-9_-]+/gi;
const FILE_NAME_EDGES = /^-+|-+$/g;
const FILE_NAME_FALLBACK = 'poster';

export interface PageRef {
  number: number;
  count: number;
}

export interface DialogControls {
  dialog: HTMLDialogElement;
  image: HTMLImageElement;
  heading: HTMLInputElement;
  nickname: HTMLInputElement;
  quantity: HTMLInputElement;
  prices: HTMLInputElement;
  commission: HTMLInputElement;
  veil: HTMLInputElement;
  note: HTMLElement;
  download: HTMLButtonElement;
  copy: HTMLButtonElement;
  share: HTMLButtonElement | null;
  downloadAll: HTMLButtonElement | null;
  format: FormatSwitch;
  pager: PagerControls | null;
  close: HTMLButtonElement;
}

export interface FormatSwitch {
  root: HTMLElement;
  selected: () => PosterFormat;
}

export interface ControlsState {
  hasBlob: boolean;
  hasExplicitArt: boolean;
  isReady: boolean;
  isBusy: boolean;
  pageIndex: number;
  pageCount: number;
}

function syncToggle(label: HTMLElement, box: HTMLElement, input: HTMLInputElement): void {
  label.classList.toggle('checkbox--active', input.checked);
  box.setAttribute('aria-checked', String(input.checked));
}

function createToggleBox(caption: string): HTMLSpanElement {
  const icon = element('span', 'checkbox__el-icon');
  const check = doneIcon(CHECK_ICON_SIZE_PX);
  check.setAttribute('aria-hidden', 'true');
  icon.append(check);
  const mark = element('span', 'checkbox__el');
  mark.append(icon);
  const box = element('span', 'checkbox__wrap');
  box.tabIndex = 0;
  box.setAttribute('role', 'checkbox');
  box.setAttribute('aria-label', caption);
  box.append(mark);
  return box;
}

function createToggle(name: string, caption: string, isChecked: boolean): { label: HTMLLabelElement; input: HTMLInputElement } {
  const input = element('input', `${DIALOG_CLASS}__${name}`);
  input.type = 'checkbox';
  input.checked = isChecked;
  const box = createToggleBox(caption);
  const label = element('label', `checkbox checkbox-size--md ${DIALOG_CLASS}__toggle`);
  label.append(input, box, element('span', 'checkbox__label', caption));
  syncToggle(label, box, input);
  input.addEventListener('change', () => syncToggle(label, box, input));
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    input.click();
  });
  return { label, input };
}

function createHeadingField(text: string): { label: HTMLLabelElement; input: HTMLInputElement } {
  const input = element('input', `input-el ${DIALOG_CLASS}__heading`);
  input.type = 'text';
  input.value = text;
  input.maxLength = HEADING_MAX_LENGTH;
  input.autocomplete = 'off';
  input.placeholder = POSTER_TEXT.headingPlaceholder;
  const wrap = element('div', 'input-wrap');
  wrap.append(input);
  const label = element('label', `input input-size--md ${DIALOG_CLASS}__field`);
  label.append(element('span', 'input-label', POSTER_TEXT.heading), wrap);
  return { label, input };
}

function createButton(className: string, name: string, text?: string): HTMLButtonElement {
  const button = element('button', `${className} ${DIALOG_CLASS}__${name}`, text);
  button.type = 'button';
  return button;
}

function createCloseButton(): HTMLButtonElement {
  const button = createButton(SITE_ICON_BUTTON, 'close');
  button.setAttribute('aria-label', POSTER_TEXT.close);
  const icon = closeIcon(CLOSE_ICON_SIZE_PX);
  icon.setAttribute('aria-hidden', 'true');
  button.append(icon);
  return button;
}

function createPreview(image: HTMLImageElement, pager: PagerControls | null): HTMLElement {
  const preview = element('div', `${DIALOG_CLASS}__preview`);
  preview.append(image);
  if (pager) {
    preview.classList.add(`${DIALOG_CLASS}__preview--paged`);
    preview.append(pager.root);
  }
  return preview;
}

function createFormatSwitch(chosen: PosterFormat, onChange: () => void): FormatSwitch {
  const root = element('div', `${DIALOG_CLASS}__formats ${SITE_SEGMENT}`);
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', POSTER_TEXT.format);
  let current = chosen;
  const options = POSTER_FORMATS.map((format) => {
    const button = createButton(SITE_TAB, 'format');
    button.append(element('span', undefined, POSTER_FORMAT_LABELS[format]));
    return { format, button };
  });
  const markSelected = (): void => {
    for (const { format, button } of options) {
      button.classList.toggle(SITE_TAB_ACTIVE, format === current);
      button.setAttribute('aria-pressed', String(format === current));
    }
  };
  for (const { format, button } of options) {
    button.addEventListener('click', () => {
      current = format;
      markSelected();
      onChange();
    });
  }
  const content = element('div', SITE_SEGMENT_CONTENT);
  content.append(...options.map(({ button }) => button));
  const inner = element('div', SITE_SEGMENT_INNER);
  inner.append(content);
  root.append(inner);
  markSelected();
  return { root, selected: () => current };
}

function createActionRow(...buttons: HTMLButtonElement[]): HTMLElement {
  const row = element('div', `${DIALOG_CLASS}__actions`);
  row.append(...buttons);
  return row;
}

export interface ControlsOptions {
  pageCount: number;
  choices: PosterChoices;
  isCommissionEnabled: boolean;
  canShare: boolean;
  onFormatChange: () => void;
}

export function createControls({ pageCount, choices, isCommissionEnabled, canShare, onFormatChange }: ControlsOptions): DialogControls {
  const dialog = element('dialog', DIALOG_CLASS);
  dialog.setAttribute('aria-label', POSTER_TEXT.title);
  const image = element('img', `${DIALOG_CLASS}__image`);
  image.alt = POSTER_TEXT.imageAlt;
  const isPaged = pageCount > 1;
  const pager = isPaged ? createPager(DIALOG_CLASS, { previous: POSTER_TEXT.previousPage, next: POSTER_TEXT.nextPage }) : null;
  const heading = createHeadingField(choices.heading);
  const nickname = createToggle('nickname', POSTER_TEXT.nickname, choices.hasNickname);
  const quantity = createToggle('quantity', POSTER_TEXT.quantity, choices.hasQuantity);
  const prices = createToggle('prices', POSTER_TEXT.prices, choices.hasPrices);
  const commission = createToggle('commission', POSTER_TEXT.commission, choices.hasCommission ?? isCommissionEnabled);
  const veil = createToggle('veil', POSTER_TEXT.veil, choices.isExplicitVeiled);
  veil.label.hidden = true;
  commission.label.classList.add(`${DIALOG_CLASS}__toggle--sub`);
  commission.label.hidden = !prices.input.checked;
  prices.input.addEventListener('change', () => {
    commission.label.hidden = !prices.input.checked;
  });
  const note = element('p', `${DIALOG_CLASS}__note`);
  note.setAttribute('role', 'status');
  const download = createButton(DOWNLOAD_BUTTON, 'download', POSTER_TEXT.download);
  const copy = createButton(COPY_BUTTON, 'copy', POSTER_TEXT.copy);
  const share = canShare ? createButton(COPY_BUTTON, 'share', POSTER_TEXT.share) : null;
  const downloadAll = isPaged ? createButton(COPY_BUTTON, 'download-all', POSTER_TEXT.downloadAll) : null;
  const format = createFormatSwitch(choices.format, onFormatChange);
  const form = element('form', `${DIALOG_CLASS}__controls`);
  form.addEventListener('submit', (event) => event.preventDefault());
  form.append(
    heading.label,
    nickname.label,
    quantity.label,
    prices.label,
    commission.label,
    veil.label,
    note,
    format.root,
    createActionRow(download, copy),
    ...[share, downloadAll].flatMap((button) => (button ? [createActionRow(button)] : []))
  );
  const body = element('div', `${DIALOG_CLASS}__body`);
  body.append(createPreview(image, pager), form);
  const close = createCloseButton();
  dialog.append(body, close);
  return {
    dialog,
    image,
    heading: heading.input,
    nickname: nickname.input,
    quantity: quantity.input,
    prices: prices.input,
    commission: commission.input,
    veil: veil.input,
    note,
    download,
    copy,
    share,
    downloadAll,
    format,
    pager,
    close,
  };
}

export function syncDialogControls(controls: DialogControls, state: ControlsState): void {
  const { hasBlob, hasExplicitArt, isReady, isBusy, pageIndex, pageCount } = state;
  for (const button of [controls.download, controls.copy, controls.share]) if (button) writeAttribute(button, 'aria-disabled', hasBlob ? null : 'true');
  const veilLabel = controls.veil.closest('label');
  if (veilLabel) veilLabel.hidden = !hasExplicitArt;
  if (controls.downloadAll) writeAttribute(controls.downloadAll, 'aria-disabled', isBusy || !isReady ? 'true' : null);
  if (controls.pager) {
    syncPager(controls.pager, {
      positionText: POSTER_TEXT.position(pageIndex + 1, pageCount),
      hasPrevious: !isBusy && pageIndex > 0,
      hasNext: !isBusy && pageIndex < pageCount - 1,
    });
  }
}

const baseNameOf = (profileSlug: string): string => {
  const safeSlug = profileSlug.replace(FILE_NAME_UNSAFE, '-').replace(FILE_NAME_EDGES, '');
  return `senkutools-poster-${safeSlug || FILE_NAME_FALLBACK}`;
};

const pageSuffixOf = (pageRef: PageRef | undefined): string => (pageRef ? `-${String(pageRef.number).padStart(String(pageRef.count).length, '0')}` : '');

export const fileNameOf = (profileSlug: string, pageRef?: PageRef, extension = PNG_EXTENSION): string =>
  `${baseNameOf(profileSlug)}${pageSuffixOf(pageRef)}.${extension}`;

export const archiveNameOf = (profileSlug: string): string => `${baseNameOf(profileSlug)}.zip`;
