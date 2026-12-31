import { createCardSearchHost, syncCardCatalogSearch } from '@/utils/catalog/card-catalog-search';
import { syncCatalogReset } from '@/utils/catalog/catalog-reset';
import type { PageFeature } from '@/utils/shared/page-loop';
import { CATALOG } from '@/utils/shared/site-places';
import type { PageHost } from './page-host';

export function createCatalogFeatures({ requestNames }: PageHost): PageFeature[] {
  const cardSearchHost = createCardSearchHost(document, requestNames);
  return [
    { name: 'catalog reset', place: CATALOG, sync: () => syncCatalogReset(document) },
    { name: 'card catalog search', place: CATALOG, sync: ({ names }) => syncCardCatalogSearch(document, names, cardSearchHost) },
  ];
}
