import { addedCards, CARD_LINK } from './cards';
import type { PackBook } from './card-packs';
import type { Database, NameBook } from './card-tables';
import type { Settings } from './settings';

export interface PageInputs {
  database: Database;
  names: NameBook | null;
  packs: PackBook | null;
  settings: Settings;
}

export interface PageFrame extends PageInputs {
  cards: HTMLAnchorElement[];
}

export interface PageFeature {
  name: string;
  place: string;
  sync: (frame: PageFrame) => void;
}

export interface PageLoopHost {
  root: Element;
  nextFrame: (run: () => void) => void;
  readInputs: () => PageInputs;
}

export interface PageLoop {
  start: (features: readonly PageFeature[]) => void;
  schedule: () => void;
  syncAll: () => void;
  stop: () => void;
}

function runFeature(feature: PageFeature, frame: PageFrame): void {
  try {
    feature.sync(frame);
  } catch (error) {
    console.error(`SenkuTools: feature ${feature.name} failed`, error);
  }
}

export function createPageLoop({ root, nextFrame, readInputs }: PageLoopHost): PageLoop {
  const waitingCards = new Set<HTMLAnchorElement>();
  let features: readonly PageFeature[] = [];
  let presentPlaces = new Set<string>();
  let isScheduled = false;

  const collect = (mutations: MutationRecord[]): void => {
    for (const card of addedCards(mutations)) waitingCards.add(card);
  };

  const schedule = (): void => {
    if (isScheduled) return;
    isScheduled = true;
    nextFrame(() => {
      isScheduled = false;
      collect(observer.takeRecords());
      sync([...waitingCards]);
    });
  };

  const observer = new MutationObserver((mutations) => {
    collect(mutations);
    schedule();
  });

  const sync = (cards: HTMLAnchorElement[]): void => {
    waitingCards.clear();
    const frame = { ...readInputs(), cards };
    const leftPlaces = presentPlaces;
    presentPlaces = new Set([...new Set(features.map(({ place }) => place))].filter((place) => root.querySelector(place) !== null));
    for (const feature of features) if (presentPlaces.has(feature.place) || leftPlaces.has(feature.place)) runFeature(feature, frame);
    observer.takeRecords();
  };

  return {
    start: (startedFeatures) => {
      features = startedFeatures;
      observer.observe(root, { childList: true, subtree: true, characterData: true });
    },
    schedule,
    syncAll: () => sync([...root.querySelectorAll<HTMLAnchorElement>(CARD_LINK)]),
    stop: () => observer.disconnect(),
  };
}
