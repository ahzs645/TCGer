import { makeWishlistsApi } from "@tcg/client-runtime/api/wishlists";
import { sessionTransport as transport } from "./transport";

export {
  type WishlistResponse,
  type WishlistCardResponse,
  type WishlistRuleResponse,
  type CreateWishlistInput,
  type UpdateWishlistInput,
  type AddWishlistCardInput,
  type AddWishlistCardsInput,
  type UpdateWishlistCardInput,
  type CreateWishlistRuleInput,
  type UpdateWishlistRuleInput,
} from "@tcg/client-runtime/api/wishlists";
export const {
  getWishlists,
  getWishlist,
  createWishlist,
  updateWishlist,
  deleteWishlist,
  addCardToWishlist,
  addCardsToWishlist,
  updateWishlistCard,
  addWishlistRule,
  updateWishlistRule,
  removeWishlistRule,
  removeCardFromWishlist,
} = makeWishlistsApi(transport);
