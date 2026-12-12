import { makeCollectionOperationsApi } from "@tcg/client-runtime/api/collection-operations";
import { sessionTransport as transport } from "./transport";

export {
  type StorageCompartment,
  type StorageContainer,
  type StoragePlacement,
  type UnsortedStorageCopy,
  type RapidEntryReceiptLine,
  type RapidEntryReceipt,
  type CostSplitResultLine,
  type CostSplitResult,
} from "@tcg/client-runtime/api/collection-operations";
export const {
  getStorageContainers,
  previewStorageAudit,
  commitStorageAudit,
  createStorageContainer,
  createStorageCompartment,
  updateStorageContainer,
  updateStorageCompartment,
  placeStorageCopy,
  removeStoragePlacement,
  createRapidEntry,
  splitAcquisitionCost,
  lookupPsaCertificate,
} = makeCollectionOperationsApi(transport);
