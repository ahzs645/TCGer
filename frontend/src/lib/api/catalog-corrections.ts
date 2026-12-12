import { makeCatalogCorrectionsApi } from "@tcg/client-runtime/api/catalog-corrections";
import { sessionTransport as transport } from "./transport";

export const {
  getCatalogCorrections,
  getCatalogCorrectionHistory,
  createCatalogCorrection,
  rollbackCatalogCorrection,
} = makeCatalogCorrectionsApi(transport);
