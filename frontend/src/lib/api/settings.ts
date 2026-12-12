import { makeSettingsApi } from "@tcg/client-runtime/api/settings";
import { sessionTransport as transport } from "./transport";

export {
  type AppSettings,
  type AdminAppSettings,
  type UpdateSettingsInput,
  type SourceKey,
  type SourceDefaults,
  type TestSourceResult,
} from "@tcg/client-runtime/api/settings";
export const {
  getSettings,
  getAdminSettings,
  updateSettings,
  getSourceDefaults,
  testSource,
} = makeSettingsApi(transport);
