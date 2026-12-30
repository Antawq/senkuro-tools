import { describe, expect, it } from 'vitest';

import { cardsPageSlugOf, profileSlugOf } from '../utils/shared/user-address';

describe('profileSlugOf', () => {
  it('reads the profile slug of a user page and of its cards page', () => {
    expect(profileSlugOf('/users/sena/cards')).toBe('sena');
    expect(profileSlugOf('/users/@249415776103056920')).toBe('@249415776103056920');
  });

  it('decodes an encoded slug', () => {
    expect(profileSlugOf('/users/%D0%BF/cards')).toBe('п');
  });

  it('is null for the reserved user paths and for pages outside the profiles', () => {
    expect(profileSlugOf('/users/settings')).toBeNull();
    expect(profileSlugOf('/users/notifications')).toBeNull();
    expect(profileSlugOf('/users/card-trades')).toBeNull();
    expect(profileSlugOf('/cards/x')).toBeNull();
  });
});

describe('cardsPageSlugOf', () => {
  it('reads the profile only on its cards page', () => {
    expect(cardsPageSlugOf('/users/phaivroh/cards')).toBe('phaivroh');
    expect(cardsPageSlugOf('/users/@12345/cards/')).toBe('@12345');
    expect(cardsPageSlugOf('/users/settings/cards')).toBeNull();
    expect(cardsPageSlugOf('/users/phaivroh')).toBeNull();
  });
});
