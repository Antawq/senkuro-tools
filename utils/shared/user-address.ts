import { decodeSafely } from './uri';

const PROFILE_PATH = /^\/users\/([^/?#]+)/;
const CARDS_PATH = /^\/users\/[^/?#]+\/cards\/?$/;
const RESERVED_PATHS = ['settings', 'notifications', 'card-trades'];

export function profileSlugOf(pathname: string): string | null {
  const encodedSlug = PROFILE_PATH.exec(pathname)?.[1];
  if (encodedSlug === undefined) return null;
  const slug = decodeSafely(encodedSlug).trim();
  return slug && !RESERVED_PATHS.includes(slug) ? slug : null;
}

export const cardsPageSlugOf = (pathname: string): string | null => (CARDS_PATH.test(pathname) ? profileSlugOf(pathname) : null);
