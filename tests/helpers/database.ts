import {
  createDatabase,
  createNameBook,
  packNames,
  packPrices,
  type CardEntry,
  type CardNames,
  type Database,
  type NameBook,
  type SourceCards,
} from '../../utils/shared/card-tables';

export type TestCards = Readonly<Record<string, CardEntry & Partial<CardNames>>>;

const sourceOf = (cards: TestCards): SourceCards => Object.fromEntries(Object.entries(cards).map(([slug, card]) => [slug, { name: '', manga: '', ...card }]));

export const databaseOf = (cards: TestCards): Database => createDatabase(packPrices(sourceOf(cards)));

export const namesOf = (cards: TestCards): NameBook => createNameBook(JSON.parse(packNames(sourceOf(cards))) as Record<string, Record<string, string>>);
