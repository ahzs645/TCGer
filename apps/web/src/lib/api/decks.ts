import { makeDecksApi } from "@tcg/client-runtime/api/decks";
import { sessionTransport as transport } from "./transport";

export {
  type DeckResponse,
  type DeckAnalysis,
  type DeckValidationResult,
  type DeckImportResult,
  type DeckOwnershipResult,
  type YdkExportResult,
  type DeckCheckoutAllocation,
  type DeckCheckoutSession,
} from "@tcg/client-runtime/api/decks";
export const {
  getDecks,
  getDeck,
  createDeck,
  updateDeck,
  deleteDeck,
  addCardToDeck,
  updateDeckCard,
  removeDeckCard,
  getDeckAnalysis,
  validateDeck,
  getDeckOwnership,
  exportDeckYdk,
  importDeck,
  getActiveDeckCheckout,
  checkoutDeck,
  checkinDeck,
} = makeDecksApi(transport);
