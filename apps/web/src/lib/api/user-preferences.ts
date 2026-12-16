import { makeUserPreferencesApi } from "@tcg/client-runtime/api/user-preferences";
import { sessionTransport as transport } from "./transport";

export { type UserPreferences } from "@tcg/client-runtime/api/user-preferences";
export const { getUserPreferences, updateUserPreferences } =
  makeUserPreferencesApi(transport);
