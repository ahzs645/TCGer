import { makeBanlistsApi } from "@tcg/client-runtime/api/banlists";
import { sessionTransport as transport } from "./transport";

export const { getCurrentYugiohBanlist, synchronizeYugiohBanlists } =
  makeBanlistsApi(transport);
