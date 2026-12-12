import { makeUserApi } from "@tcg/client-runtime/api/user";
import { sessionTransport as transport } from "./transport";

export {
  type UserProfile,
  type UpdateProfileInput,
  type ChangePasswordInput,
} from "@tcg/client-runtime/api/user";
export const { getUserProfile, updateUserProfile, changePassword } =
  makeUserApi(transport);
