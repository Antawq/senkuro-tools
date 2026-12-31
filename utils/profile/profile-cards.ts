import type { Database } from '../shared/card-tables';
import { execute, type Transport } from '../shared/graphql';
import { F_UNIT, formatAmount, formatByRank, formatShardsByRank, formatUnpriced, valueSide, type Valuation } from '../shared/trade-value';
import { fetchUserCards, type FetchOptions, type UserCard } from './user-cards';

export interface ProfileValueSummary {
  formattedF: string;
  bank: string[];
  cards: string[];
  shards: string[];
  shardBank: string[];
  totalCards: number;
  totalShards: number;
}

const USER_BY_SLUG = 'query User($slug: String!) { user(slug: $slug) { id name } }';

interface UserData {
  user?: { id?: string; name?: string | null } | null;
}

export async function fetchProfileUser(slug: string, transport?: Transport, signal?: AbortSignal): Promise<{ id: string; name: string } | null> {
  const data = await execute<UserData>(null, USER_BY_SLUG, 'User', { slug }, transport, signal);
  const user = data?.user;
  if (!user?.id) return null;
  return { id: String(user.id), name: user.name || slug };
}

export const fetchProfileCards = (userId: string, options?: FetchOptions, transport?: Transport): Promise<UserCard[]> =>
  fetchUserCards(userId, options, transport);

const sumQuantity = (cards: UserCard[]): number => cards.reduce((total, card) => total + card.quantity, 0);

export function calculateProfileValue(cards: UserCard[], db: Database, valuation: Valuation): ProfileValueSummary {
  const value = valueSide({ cards, hidden: 0 }, db, valuation);
  const whole = cards.filter((card) => !card.shard);
  const shards = cards.filter((card) => card.shard);
  return {
    formattedF: `${formatAmount(value.f)}${F_UNIT}`,
    bank: formatByRank(value.bank),
    cards: [...formatByRank(value.count), ...formatUnpriced(value.unknown)],
    shards: [...formatShardsByRank(value.shards), ...formatUnpriced(value.shardUnknown, { shard: true })],
    shardBank: formatShardsByRank(value.shardBank),
    totalCards: sumQuantity(whole),
    totalShards: sumQuantity(shards),
  };
}
