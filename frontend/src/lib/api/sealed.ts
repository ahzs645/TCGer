import { makeSealedApi } from "@tcg/client-runtime/api/sealed";
import { sessionTransport as transport } from "./transport";

export {
  type CreateSealedInventoryInput,
  type CreateSealedOpeningInput,
  type PackOpeningResult,
  type RecordOpenedCardSaleInput,
  type SealedInventoryResponse,
  type SealedLedgerCard,
  type SealedOpeningLedger,
  type SealedProductResponse,
  type UpdateSealedInventoryInput,
  type CustomSealedProductInput,
  type SealedOpeningResponse,
  type SealedOpenedCardResponse,
} from "@tcg/client-runtime/api/sealed";
export const {
  getSealedProducts,
  getSealedProduct,
  createCustomSealedProduct,
  updateCustomSealedProduct,
  deleteCustomSealedProduct,
  simulatePackOpening,
  getSealedInventory,
  addSealedInventory,
  updateSealedInventory,
  deleteSealedInventory,
  getSealedOpenings,
  createSealedOpening,
  recordOpenedCardSale,
} = makeSealedApi(transport);
