import { makeLibraryChangesApi } from "./api/library-changes";
import { makeAnalyticsApi } from "./api/analytics";
import { makeBackupsApi } from "./api/backups";
import { makeBanlistsApi } from "./api/banlists";
import { makeBinderPagesApi } from "./api/binder-pages";
import { makeCardGeometryApi } from "./api/card-geometry";
import { makeCardsApi } from "./api/cards";
import { makeCatalogCorrectionsApi } from "./api/catalog-corrections";
import { makeCollectionOperationsApi } from "./api/collection-operations";
import { makeCollectionsApi } from "./api/collections";
import { makeDecksApi } from "./api/decks";
import { makeGuidesApi } from "./api/guides";
import { makeInventoryIntakeApi } from "./api/inventory-intake";
import { makeNotificationsApi } from "./api/notifications";
import { makeOnlineCodesApi } from "./api/online-codes";
import { makePricingApi } from "./api/pricing";
import { makePublicCollectionsApi } from "./api/public-collections";
import { makeScanSessionsApi } from "./api/scan-sessions";
import { makeScanApi } from "./api/scan";
import { makeSealedApi } from "./api/sealed";
import { makeSettingsApi } from "./api/settings";
import { makeTradingApi } from "./api/trading";
import { makeUserPreferencesApi } from "./api/user-preferences";
import { makeUserApi } from "./api/user";
import { makeWishlistsApi } from "./api/wishlists";
import type { ApiTransport } from "./transport";

export function makeApi(transport: ApiTransport) {
  return {
    libraryChanges: makeLibraryChangesApi(transport),
    analytics: makeAnalyticsApi(transport),
    backups: makeBackupsApi(transport),
    banlists: makeBanlistsApi(transport),
    binderPages: makeBinderPagesApi(transport),
    cardGeometry: makeCardGeometryApi(transport),
    cards: makeCardsApi(transport),
    catalogCorrections: makeCatalogCorrectionsApi(transport),
    collectionOperations: makeCollectionOperationsApi(transport),
    collections: makeCollectionsApi(transport),
    decks: makeDecksApi(transport),
    guides: makeGuidesApi(transport),
    inventoryIntake: makeInventoryIntakeApi(transport),
    notifications: makeNotificationsApi(transport),
    onlineCodes: makeOnlineCodesApi(transport),
    pricing: makePricingApi(transport),
    publicCollections: makePublicCollectionsApi(transport),
    scanSessions: makeScanSessionsApi(transport),
    scan: makeScanApi(transport),
    sealed: makeSealedApi(transport),
    settings: makeSettingsApi(transport),
    trading: makeTradingApi(transport),
    userPreferences: makeUserPreferencesApi(transport),
    user: makeUserApi(transport),
    wishlists: makeWishlistsApi(transport),
  };
}
export type Api = ReturnType<typeof makeApi>;
