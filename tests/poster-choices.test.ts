import { describe, expect, it } from 'vitest';

import { DEFAULT_CHOICES, toPosterChoices } from '../utils/poster/poster-choices';

describe('the stored choices of a poster', () => {
  it('are read back as they were stored', () => {
    const choices = { heading: 'Меняю', hasNickname: false, hasQuantity: false, hasPrices: true, hasCommission: false, isExplicitVeiled: false, format: 'png' };
    expect(toPosterChoices(choices)).toEqual(choices);
  });

  it('are the defaults when nothing or something else is stored, part by part', () => {
    for (const stored of [undefined, null, 'x', 7]) expect(toPosterChoices(stored)).toEqual(DEFAULT_CHOICES);
    expect(toPosterChoices({ heading: 5, hasPrices: true, format: 'gif', hasCommission: 'yes' })).toEqual({ ...DEFAULT_CHOICES, hasPrices: true });
  });

  it('keep a heading no longer than the field takes', () => {
    expect(toPosterChoices({ heading: 'x'.repeat(90) }).heading).toHaveLength(60);
  });
});
