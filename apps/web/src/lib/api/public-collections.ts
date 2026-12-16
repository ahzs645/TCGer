import { makePublicCollectionsApi } from "@tcg/client-runtime/api/public-collections";
import { publicTransport as transport } from "./transport";

export {
  type PublicCollectionCard,
  type PublicCollection,
} from "@tcg/client-runtime/api/public-collections";
export const { getPublicCollection } = makePublicCollectionsApi(transport);
