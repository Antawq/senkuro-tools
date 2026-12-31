import { isAppMounted } from '../shared/app-mounted';
import { normalizeText, searchWordsOf } from '../shared/card-search';
import type { NameBook } from '../shared/card-tables';
import { childWithClass, element } from '../shared/dom';
import { execute } from '../shared/graphql';
import { SEARCH_CLASS } from '../shared/modal-filter-nodes';
import { CATALOG } from '../shared/site-places';
import { createSuggestionList, type Suggestion } from '../shared/suggestion-list';
import { closeIcon, searchIcon } from '../shared/svg';
import { characterFilterSignal } from './character-filter';

export const CARD_SEARCH_CLASS = 'senkutools-card-search';
export const CARD_SEARCH_TEXT = {
  field: 'Имя персонажа',
  placeholder: 'Имя персонажа...',
  clear: 'Очистить',
  nothing: 'Персонаж не найден',
  failed: 'Не удалось найти персонажа',
} as const;

const CARDS_CATALOG_PATH = /^\/browse\/cards(\/|$)/;
const CATALOG_NAV_CLASS = 'catalog-cnt__nav';
const SUGGESTION_LIMIT = 8;
const ICON_SIZE_PX = 16;
const CARD_CHARACTER = 'query CardCharacter($slug: String!) { card(slug: $slug) { character { id } } }';

export interface CharacterSuggestion extends Suggestion {
  slug: string;
}

interface CatalogSearch {
  root: HTMLElement;
  learnNames: (book: NameBook | null) => void;
}

interface IndexedCard extends CharacterSuggestion {
  text: string;
}

interface CardCharacterData {
  card?: { character?: { id?: unknown } | null } | null;
}

export interface CardSearchHost {
  findCharacterId: (slug: string) => Promise<string | null>;
  applyCharacter: (characterId: string) => void;
  requestNames: () => void;
}

const indexes = new WeakMap<NameBook, IndexedCard[]>();

function indexOf(names: NameBook): IndexedCard[] {
  let index = indexes.get(names);
  if (!index) {
    const seen = new Set<string>();
    index = [];
    for (const [slug, entry] of names) {
      const name = entry.name.trim();
      if (!name) continue;
      const note = entry.manga.trim();
      const key = `${name}\n${note}`;
      if (seen.has(key)) continue;
      seen.add(key);
      index.push({ slug, name, note, text: normalizeText(`${name} ${note} ${slug.replaceAll('-', ' ')}`) });
    }
    indexes.set(names, index);
  }
  return index;
}

export function suggestCharacters(names: NameBook, query: string): CharacterSuggestion[] {
  const words = searchWordsOf(query);
  if (words.length === 0) return [];
  const suggestions: CharacterSuggestion[] = [];
  for (const card of indexOf(names)) {
    if (!words.every((word) => card.text.includes(word))) continue;
    suggestions.push({ slug: card.slug, name: card.name, note: card.note });
    if (suggestions.length === SUGGESTION_LIMIT) break;
  }
  return suggestions;
}

export async function fetchCharacterId(slug: string): Promise<string | null> {
  const data = await execute<CardCharacterData>(null, CARD_CHARACTER, 'CardCharacter', { slug });
  const id = data.card?.character?.id;
  return typeof id === 'string' && id !== '' ? id : null;
}

export const createCardSearchHost = (pageDocument: Document, requestNames: () => void): CardSearchHost => ({
  requestNames,
  findCharacterId: fetchCharacterId,
  applyCharacter: (characterId) =>
    void pageDocument.dispatchEvent(new CustomEvent(characterFilterSignal.name, { detail: characterFilterSignal.encode({ characterId }) })),
});

function createSearch(host: CardSearchHost): CatalogSearch {
  const root = element('div', `${SEARCH_CLASS} ${SEARCH_CLASS}--open ${CARD_SEARCH_CLASS}`);
  const box = element('div', `${SEARCH_CLASS}__box`);
  const icon = element('span', `${SEARCH_CLASS}__close`);
  icon.setAttribute('aria-hidden', 'true');
  icon.append(searchIcon(ICON_SIZE_PX));
  const input = element('input', `${SEARCH_CLASS}__input`);
  input.type = 'text';
  input.placeholder = CARD_SEARCH_TEXT.placeholder;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('aria-label', CARD_SEARCH_TEXT.field);
  const clear = element('button', `${SEARCH_CLASS}__clear`);
  clear.type = 'button';
  clear.title = CARD_SEARCH_TEXT.clear;
  clear.setAttribute('aria-label', CARD_SEARCH_TEXT.clear);
  clear.hidden = true;
  clear.append(closeIcon(ICON_SIZE_PX));
  let suggestions: CharacterSuggestion[] = [];
  let names: NameBook | null = null;

  const pick = (suggestion: CharacterSuggestion): void => {
    input.value = suggestion.name;
    list.close();
    host.findCharacterId(suggestion.slug).then(
      (characterId) => (characterId ? host.applyCharacter(characterId) : list.showNote(CARD_SEARCH_TEXT.failed)),
      () => list.showNote(CARD_SEARCH_TEXT.failed)
    );
  };
  const list = createSuggestionList<CharacterSuggestion>(input, pick);
  const refresh = (): void => {
    clear.hidden = input.value === '';
    suggestions = names ? suggestCharacters(names, input.value) : [];
    if (!names || input.value.trim() === '') return list.close();
    if (suggestions.length === 0) return list.showNote(CARD_SEARCH_TEXT.nothing);
    list.show(suggestions);
  };
  const reset = (): void => {
    input.value = '';
    refresh();
    input.focus();
  };

  input.addEventListener('input', refresh);
  input.addEventListener('focus', () => {
    host.requestNames();
    refresh();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') list.step(event.key === 'ArrowDown' ? 1 : -1);
    else if (event.key !== 'Enter' || !suggestions[0]) return;
    else if (!list.pickActive()) pick(suggestions[0]);
    event.preventDefault();
  });
  clear.addEventListener('click', reset);
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || input.value === '') return;
    event.preventDefault();
    event.stopPropagation();
    reset();
  });
  root.addEventListener('focusout', (event) => {
    if (!(event.relatedTarget instanceof Node && root.contains(event.relatedTarget))) list.close();
  });
  box.append(icon, input, clear);
  box.append(list.root);
  root.append(box);
  return {
    root,
    learnNames: (book) => {
      if (names === book) return;
      names = book;
      if (root.contains(root.ownerDocument.activeElement)) refresh();
    },
  };
}

const searchByRoot = new WeakMap<Element, CatalogSearch>();

export function syncCardCatalogSearch(pageDocument: Document, names: NameBook | null, host: CardSearchHost): void {
  const catalog = pageDocument.querySelector(CATALOG);
  const isCardsCatalog = CARDS_CATALOG_PATH.test(pageDocument.defaultView?.location.pathname ?? '');
  const placed = pageDocument.querySelector(`.${CARD_SEARCH_CLASS}`);
  if (!catalog || !isCardsCatalog || !isAppMounted(pageDocument)) return placed?.remove();
  const known = placed && searchByRoot.get(placed);
  if (known && placed.parentElement === catalog) return known.learnNames(names);
  placed?.remove();
  const search = createSearch(host);
  searchByRoot.set(search.root, search);
  search.learnNames(names);
  const nav = childWithClass(catalog, CATALOG_NAV_CLASS);
  if (nav) nav.after(search.root);
  else catalog.prepend(search.root);
}
