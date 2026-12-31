import { normalizeText } from './card-search';
import { execute, type Transport } from './graphql';
import { hasWords } from './search-terms';

const PACK_LIMIT = 100;
const PACK_LANGUAGE = 'RU';
const CARD_PACKS = `query CardPacks($first: Int!) {
  cardPacks(first: $first, orderBy: {field: CREATED_AT, direction: DESC}) { edges { node { titles { lang content } cards { slug } } } }
}`;

export interface CardPack {
  title: string;
  text: string;
  cardIds: ReadonlySet<string>;
}

export type PackBook = readonly CardPack[];

interface PackNode {
  titles?: ({ lang?: unknown; content?: unknown } | null)[] | null;
  cards?: ({ slug?: unknown } | null)[] | null;
}

interface PacksAnswer {
  cardPacks?: { edges?: ({ node?: PackNode | null } | null)[] | null } | null;
}

function cardIdOf(preview: { slug?: unknown } | null): string | null {
  const cardNumber = typeof preview?.slug === 'string' ? /^@(\d+)$/.exec(preview.slug)?.[1] : undefined;
  return cardNumber === undefined ? null : btoa(`CARD:${cardNumber}`).replace(/=+$/, '');
}

function readPack({ titles, cards }: PackNode): CardPack | null {
  const known = (titles ?? []).flatMap((title) =>
    typeof title?.content === 'string' && title.content !== '' ? [{ lang: title.lang, content: title.content }] : []
  );
  const title = (known.find(({ lang }) => lang === PACK_LANGUAGE) ?? known[0])?.content;
  const cardIds = new Set((cards ?? []).flatMap((preview) => cardIdOf(preview) ?? []));
  if (title === undefined || cardIds.size === 0) return null;
  return { title, text: normalizeText(known.map(({ content }) => content).join(' ')), cardIds };
}

export async function fetchCardPacks(transport?: Transport): Promise<PackBook> {
  const { cardPacks } = await execute<PacksAnswer>(null, CARD_PACKS, 'CardPacks', { first: PACK_LIMIT }, transport);
  return (cardPacks?.edges ?? []).flatMap((edge) => (edge?.node ? (readPack(edge.node) ?? []) : []));
}

export const findPacks = (packs: PackBook, words: readonly string[]): CardPack[] => packs.filter(({ text }) => hasWords(text, words));
