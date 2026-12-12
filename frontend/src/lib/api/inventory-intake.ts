import { makeInventoryIntakeApi } from "@tcg/client-runtime/api/inventory-intake";
import { sessionTransport as transport } from "./transport";

export {
  type InventoryIntakeRequest,
  type InventoryIntakeReceipt,
} from "@tcg/client-runtime/api/inventory-intake";
export const { commitInventoryIntake } = makeInventoryIntakeApi(transport);
