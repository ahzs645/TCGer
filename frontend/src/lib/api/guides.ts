import { makeGuidesApi } from "@tcg/client-runtime/api/guides";
import { sessionTransport as transport } from "./transport";

export const {
  getCollectionGuides,
  followCollectionGuide,
  getCollectionGuideItems,
  searchCollectionGuideCards,
} = makeGuidesApi(transport);
