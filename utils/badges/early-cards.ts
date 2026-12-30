import { CARD_LINK } from '../shared/cards';
import { addedCards } from '../shared/render-loop';

export function watchEarlyCards(pageDocument: Document, paint: (cards: HTMLAnchorElement[]) => void): () => void {
  const paintAny = (cards: HTMLAnchorElement[]): void => {
    if (cards.length > 0) paint(cards);
  };
  const observer = new MutationObserver((mutations) => paintAny(addedCards(mutations)));
  observer.observe(pageDocument, { childList: true, subtree: true });
  paintAny([...pageDocument.querySelectorAll<HTMLAnchorElement>(CARD_LINK)]);
  return () => observer.disconnect();
}
