import { makeOnlineCodesApi } from "@tcg/client-runtime/api/online-codes";
import { sessionTransport as transport } from "./transport";

export {
  type CreateOnlineCodeBatch,
  type CreateOnlineCodeBatchResult,
  type OnlineCode,
  type OnlineCodeStatus,
  type TcgCode,
  type UpdateOnlineCodeInput,
} from "@tcg/client-runtime/api/online-codes";
export const {
  getOnlineCodes,
  createOnlineCodes,
  updateOnlineCode,
  deleteOnlineCode,
} = makeOnlineCodesApi(transport);
