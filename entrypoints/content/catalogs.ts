import { createCardSearchHost, syncCardCatalogSearch } from '@/utils/catalog/card-catalog-search';
import { syncCatalogReset } from '@/utils/catalog/catalog-reset';
import type { PageFeature } from '@/utils/shared/page-loop';
import { CATALOG } from '@/utils/shared/site-places';

export function createCatalogFeatures(): PageFeature[] {
  const cardSearchHost = createCardSearchHost(document);
  return [
    { name: 'catalog reset', place: CATALOG, sync: () => syncCatalogReset(document) },
    { name: 'card catalog search', place: CATALOG, sync: ({ database }) => syncCardCatalogSearch(document, database, cardSearchHost) },
  ];
}
