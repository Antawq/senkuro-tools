import { storage } from 'wxt/utils/storage';

import { DEFAULT_POSTER_FORMAT, POSTER_FORMATS, type PosterFormat } from './poster-format';

export interface PosterChoices {
  heading: string;
  hasNickname: boolean;
  hasQuantity: boolean;
  hasPrices: boolean;
  hasCommission: boolean | null;
  isExplicitVeiled: boolean;
  format: PosterFormat;
}

export const HEADING_MAX_LENGTH = 60;

export const DEFAULT_CHOICES: PosterChoices = {
  heading: '',
  hasNickname: true,
  hasQuantity: true,
  hasPrices: false,
  hasCommission: null,
  isExplicitVeiled: true,
  format: DEFAULT_POSTER_FORMAT,
};

const STORED_CHOICES = storage.defineItem<unknown>('local:posterChoices');

const flagOr = (candidate: unknown, fallback: boolean): boolean => (typeof candidate === 'boolean' ? candidate : fallback);

export function toPosterChoices(stored: unknown): PosterChoices {
  const { heading, hasNickname, hasQuantity, hasPrices, hasCommission, isExplicitVeiled, format } = (stored ?? {}) as Partial<
    Record<keyof PosterChoices, unknown>
  >;
  return {
    heading: typeof heading === 'string' ? heading.slice(0, HEADING_MAX_LENGTH) : DEFAULT_CHOICES.heading,
    hasNickname: flagOr(hasNickname, DEFAULT_CHOICES.hasNickname),
    hasQuantity: flagOr(hasQuantity, DEFAULT_CHOICES.hasQuantity),
    hasPrices: flagOr(hasPrices, DEFAULT_CHOICES.hasPrices),
    hasCommission: typeof hasCommission === 'boolean' ? hasCommission : DEFAULT_CHOICES.hasCommission,
    isExplicitVeiled: flagOr(isExplicitVeiled, DEFAULT_CHOICES.isExplicitVeiled),
    format: POSTER_FORMATS.find((known) => known === format) ?? DEFAULT_CHOICES.format,
  };
}

export const loadPosterChoices = (): Promise<PosterChoices> =>
  STORED_CHOICES.getValue().then(toPosterChoices, (error: unknown) => {
    console.warn('SenkuTools: poster choices not read', error);
    return DEFAULT_CHOICES;
  });

export const savePosterChoices = (choices: PosterChoices): Promise<void> =>
  STORED_CHOICES.setValue(choices).catch((error: unknown) => console.warn('SenkuTools: poster choices not saved', error));
