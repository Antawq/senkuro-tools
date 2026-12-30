import { SITE_SEGMENT, SITE_SEGMENT_CONTENT, SITE_SEGMENT_INNER, SITE_TAB, SITE_TAB_ACTIVE, childWithClass, element } from '../shared/dom';
import type { ShardView } from '../shared/list-filters';
import { CATALOG_STEP, HEADER, RESULTS_CLASS } from '../shared/trade-modal';

const SHARD_ROW = '.card-collect-preview--shard';
const WINDOWS_WITHOUT_SHARDS = ['для переплавки', 'для раскола', CATALOG_STEP];

const SWITCH = 'senkutools-shard-switch';
const SWITCH_BUTTON = `${SWITCH}__button`;
const GROUP_LABEL = 'Что показывать';

const VIEW_LABELS: Record<ShardView, string> = { all: 'Все', cards: 'Карты', shards: 'Осколки' };

const VIEWS = Object.keys(VIEW_LABELS) as ShardView[];

function markActive(shardSwitch: Element, view: ShardView): void {
  for (const button of shardSwitch.querySelectorAll<HTMLButtonElement>(`.${SWITCH_BUTTON}`)) {
    const isActive = button.dataset.senkutoolsShardOption === view;
    button.classList.toggle(SITE_TAB_ACTIVE, isActive);
    button.setAttribute('aria-pressed', String(isActive));
  }
}

function createShardSwitch(select: (view: ShardView) => void): HTMLElement {
  const shardSwitch = element('div', `${SWITCH} ${SITE_SEGMENT}`);
  shardSwitch.setAttribute('role', 'group');
  shardSwitch.setAttribute('aria-label', GROUP_LABEL);
  const inner = element('div', SITE_SEGMENT_INNER);
  const content = element('div', SITE_SEGMENT_CONTENT);
  for (const option of VIEWS) {
    const button = element('button', `${SWITCH_BUTTON} ${SITE_TAB}`);
    button.type = 'button';
    button.dataset.senkutoolsShardOption = option;
    button.append(element('span', undefined, VIEW_LABELS[option]));
    button.addEventListener('click', () => select(option));
    content.append(button);
  }
  inner.append(content);
  shardSwitch.append(inner);
  return shardSwitch;
}

const isShardWindow = (modal: Element): boolean => {
  const header = modal.querySelector(HEADER)?.textContent ?? '';
  return header.trim() !== '' && !WINDOWS_WITHOUT_SHARDS.some((phrase) => header.includes(phrase));
};

export const canListShards = (modal: Element): boolean => isShardWindow(modal) || modal.querySelector(`.${RESULTS_CLASS} ${SHARD_ROW}`) !== null;

export const removeShardSwitch = (picker: Element): void => childWithClass(picker, SWITCH)?.remove();

export function syncShardSwitch(picker: Element, view: ShardView, select: (view: ShardView) => void): void {
  const results = childWithClass(picker, RESULTS_CLASS);
  if (!results) return removeShardSwitch(picker);
  const shardSwitch = childWithClass(picker, SWITCH) ?? createShardSwitch(select);
  if (results.previousElementSibling !== shardSwitch) results.before(shardSwitch);
  markActive(shardSwitch, view);
}
