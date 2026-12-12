import { makeCardsApi } from "@tcg/client-runtime/api/cards";
import { sessionTransport as transport } from "./transport";

export {
  type SetsResponse,
  type SetCardsResponse,
} from "@tcg/client-runtime/api/cards";
export const {
  searchCards,
  searchAllCards,
  searchCardsByArtist,
  searchCardsByCollectionTag,
  getSets,
  getSetCards,
} = makeCardsApi(transport);
