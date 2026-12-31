import { isAppMounted } from '../shared/app-mounted';
import type { Database } from '../shared/card-tables';
import { element } from '../shared/dom';
import { chevronIcon } from '../shared/svg';
import type { Valuation } from '../shared/trade-value';
import { profileSlugOf } from '../shared/user-address';
import { calculateProfileValue } from './profile-cards';
import { countedAtText, createPopover, keepInView } from './profile-popover';
import { isOld } from './profile-store';
import { createProfileValue, type ValueState } from './profile-value';

export const WIDGET_ID = 'senkuro-profile-card-value';

const CHIP = 'senkuro-profile-f-chip';
const TRIGGER = 'senkuro-f-chip-content';
const TEXT_CLASS = 'senkuro-f-text';
const OPEN = 'senkuro-popover-active';
const OLD = 'senkuro-old';
const STATE_CLASSES = { uncounted: 'senkuro-idle', counting: 'senkuro-loading', failed: 'senkuro-error', counted: 'senkuro-counted' } as const;

const TEXT = {
  uncounted: 'Посчитать ценность',
  counting: 'Считаем F...',
  recounting: 'Обновление...',
  failed: 'ошибка (повторить)',
} as const;

const TRADE_WINDOW = '.modal-content--trade, .modal-trade';

const NICKNAME_HEADING = '.client-header header h1, .client-header h1, .client-panel__info h1, h1.caption-size-lg, h1.caption';

const NICKNAME_HOSTS: [string, (host: Element, chip: HTMLElement) => void][] = [
  ['.client-header header', (host, chip) => host.append(chip)],
  ['.client-header', (host, chip) => host.append(chip)],
  ['.nav-mobile__left', (host, chip) => host.append(chip)],
  ['.client-panel__info', (host, chip) => host.prepend(chip)],
];

export const NICKNAME_PLACES = [NICKNAME_HEADING, ...NICKNAME_HOSTS.map(([selector]) => selector)].join(', ');

export interface ChipInputs {
  database: Database;
  valuation: Valuation;
}

export interface ProfileChip {
  sync: (inputs: ChipInputs) => void;
  outdate: (slug: string) => Promise<void>;
  closeOutside: (event: Event) => void;
  leave: () => void;
  stop: () => void;
}

interface NicknamePlace {
  container: Element;
  insert: (chip: HTMLElement) => void;
}

interface Widget {
  slug: string;
  root: HTMLElement;
  trigger: HTMLButtonElement;
  popover: HTMLElement | null;
  drawnKey: string | null;
}

export function findNicknamePlace(): NicknamePlace | null {
  const heading = document.querySelector(NICKNAME_HEADING);
  if (heading?.parentElement) return { container: heading.parentElement, insert: (chip) => heading.after(chip) };
  for (const [selector, insert] of NICKNAME_HOSTS) {
    const host = document.querySelector(selector);
    if (host) return { container: host, insert: (chip) => insert(host, chip) };
  }
  return null;
}

const isTradeOpen = (): boolean => document.querySelector(TRADE_WINDOW) !== null;

const valuationKey = ({ commission, valueBySplit, valueBasis, excludeShards }: Valuation): unknown[] => [commission, valueBySplit, valueBasis, excludeShards];

function keyOf(state: ValueState, valuation: Valuation): string {
  if (state.name === 'counted') return JSON.stringify([state.name, state.collection.at, isOld(state.collection), ...valuationKey(valuation)]);
  return JSON.stringify(state);
}

function setOpen({ root, trigger }: Widget, isOpen: boolean): void {
  root.classList.toggle(OPEN, isOpen);
  if (trigger.hasAttribute('aria-expanded')) trigger.setAttribute('aria-expanded', String(isOpen));
}

const countingText = ({ loadedCount, isAgain }: Extract<ValueState, { name: 'counting' }>): string => {
  if (loadedCount > 0) return `Карт: ${loadedCount}...`;
  return isAgain ? TEXT.recounting : TEXT.counting;
};

function triggerNodes(state: Exclude<ValueState, { name: 'counted' }>): Node[] {
  if (state.name !== 'counting') return [element('span', TEXT_CLASS, TEXT[state.name])];
  return [element('span', 'senkuro-chip-spinner'), element('span', TEXT_CLASS, countingText(state))];
}

export function createProfileChip(): ProfileChip {
  let inputs: ChipInputs | null = null;
  let widget: Widget | null = null;

  const press = (event: MouseEvent): void => {
    if (!widget) return;
    const state = profileValue.read(widget.slug);
    const isInPopover = event.target instanceof Node && widget.popover?.contains(event.target);
    if (!state || state.name === 'counting' || isInPopover) return;
    event.stopPropagation();
    if (state.name !== 'counted') return profileValue.count(widget.slug);
    setOpen(widget, !widget.root.classList.contains(OPEN));
    showPopoverInView();
  };

  const showPopoverInView = (): void => {
    if (widget?.popover) keepInView(widget.popover);
  };

  const createWidget = (slug: string): Widget => {
    document.getElementById(WIDGET_ID)?.remove();
    const root = element('div', CHIP);
    root.id = WIDGET_ID;
    root.dataset.slug = slug;
    const trigger = element('button', TRIGGER);
    trigger.type = 'button';
    root.append(trigger);
    root.addEventListener('click', press);
    root.addEventListener('mouseenter', showPopoverInView);
    return { slug, root, trigger, popover: null, drawnKey: null };
  };

  const removeWidget = (): void => {
    widget?.root.remove();
    widget = null;
  };

  const drawCounted = (target: Widget, { collection }: Extract<ValueState, { name: 'counted' }>, { database, valuation }: ChipInputs): void => {
    const { slug, root, trigger } = target;
    const summary = calculateProfileValue(collection.cards, database, valuation);
    const isCollectionOld = isOld(collection);
    root.classList.toggle(OLD, isCollectionOld);
    trigger.replaceChildren(element('span', 'senkuro-f-value', summary.formattedF), chevronIcon('senkuro-chip-arrow'));
    trigger.setAttribute('aria-expanded', String(root.classList.contains(OPEN)));
    if (isCollectionOld) trigger.title = countedAtText(collection.at);
    target.popover = createPopover(summary, collection.at, () => profileValue.count(slug));
    root.append(target.popover);
    if (root.matches(':hover') || root.classList.contains(OPEN)) showPopoverInView();
  };

  const drawState = (target: Widget, state: ValueState, chipInputs: ChipInputs): void => {
    const key = keyOf(state, chipInputs.valuation);
    if (target.drawnKey === key) return;
    target.drawnKey = key;
    const { root, trigger } = target;
    target.popover?.remove();
    target.popover = null;
    root.classList.remove(...Object.values(STATE_CLASSES), OLD);
    root.classList.add(STATE_CLASSES[state.name]);
    for (const name of ['aria-expanded', 'aria-busy', 'title']) trigger.removeAttribute(name);
    if (state.name === 'counted') return drawCounted(target, state, chipInputs);
    root.classList.remove(OPEN);
    if (state.name === 'counting') trigger.setAttribute('aria-busy', 'true');
    trigger.replaceChildren(...triggerNodes(state));
  };

  const draw = (): void => {
    if (!inputs) return;
    const slug = profileSlugOf(window.location.pathname);
    if (!slug) return leave();
    const isTrading = isTradeOpen();
    if (isTrading) profileValue.stopCounting();
    const state = profileValue.read(slug);
    const place = findNicknamePlace();
    if (!state || !place || !isAppMounted(document)) return;
    if (widget?.slug !== slug) removeWidget();
    if (!widget && isTrading) return;
    widget ??= createWidget(slug);
    if (!place.container.contains(widget.root)) place.insert(widget.root);
    drawState(widget, state, inputs);
  };

  const leave = (): void => {
    removeWidget();
    profileValue.leave();
  };

  const profileValue = createProfileValue(draw);

  return {
    sync(nextInputs) {
      inputs = nextInputs;
      draw();
    },
    outdate: profileValue.outdate,
    closeOutside({ target }) {
      if (widget && !(target instanceof Node && widget.root.contains(target))) setOpen(widget, false);
    },
    leave,
    stop() {
      inputs = null;
      profileValue.stopCounting();
    },
  };
}
