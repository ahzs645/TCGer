import type { ApiTransport } from "../transport";
import type {
  CreateWishlistInput,
  UpdateWishlistInput,
  AddWishlistCardInput,
  AddWishlistCardsInput,
  UpdateWishlistCardInput,
  CreateWishlistRuleInput,
  UpdateWishlistRuleInput,
  WishlistResponse,
  WishlistCardResponse,
  WishlistRuleResponse,
} from "@tcg/api-types";
export type {
  WishlistResponse,
  WishlistCardResponse,
  WishlistRuleResponse,
  CreateWishlistInput,
  UpdateWishlistInput,
  AddWishlistCardInput,
  AddWishlistCardsInput,
  UpdateWishlistCardInput,
  CreateWishlistRuleInput,
  UpdateWishlistRuleInput,
};

export function makeWishlistsApi({
  baseUrl,
  request: requestHttp,
}: ApiTransport) {
  async function getWishlists(token: string): Promise<WishlistResponse[]> {
    const response = await requestHttp(`${baseUrl}/wishlists`, {
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to fetch wishlists");
    }

    return response.json();
  }

  async function getWishlist(
    token: string,
    wishlistId: string,
  ): Promise<WishlistResponse> {
    const response = await requestHttp(
      `${baseUrl}/wishlists/${encodeURIComponent(wishlistId)}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      },
    );

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to fetch wishlist");
    }

    return response.json();
  }

  async function createWishlist(
    token: string,
    data: CreateWishlistInput,
  ): Promise<WishlistResponse> {
    const response = await requestHttp(`${baseUrl}/wishlists`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to create wishlist");
    }

    return response.json();
  }

  async function updateWishlist(
    token: string,
    wishlistId: string,
    data: UpdateWishlistInput,
  ): Promise<WishlistResponse> {
    const response = await requestHttp(
      `${baseUrl}/wishlists/${encodeURIComponent(wishlistId)}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
      },
    );

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to update wishlist");
    }

    return response.json();
  }

  async function deleteWishlist(
    token: string,
    wishlistId: string,
  ): Promise<void> {
    const response = await requestHttp(
      `${baseUrl}/wishlists/${encodeURIComponent(wishlistId)}`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    );

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to delete wishlist");
    }
  }

  async function addCardToWishlist(
    token: string,
    wishlistId: string,
    data: AddWishlistCardInput,
  ): Promise<WishlistCardResponse> {
    const response = await requestHttp(
      `${baseUrl}/wishlists/${encodeURIComponent(wishlistId)}/cards`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
      },
    );

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to add card to wishlist");
    }

    return response.json();
  }

  async function addCardsToWishlist(
    token: string,
    wishlistId: string,
    data: AddWishlistCardsInput,
  ): Promise<WishlistResponse> {
    const response = await requestHttp(
      `${baseUrl}/wishlists/${encodeURIComponent(wishlistId)}/cards/batch`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
      },
    );

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to add cards to wishlist");
    }

    return response.json();
  }

  async function updateWishlistCard(
    token: string,
    wishlistId: string,
    cardId: string,
    data: UpdateWishlistCardInput,
  ): Promise<WishlistCardResponse> {
    const response = await requestHttp(
      `${baseUrl}/wishlists/${encodeURIComponent(wishlistId)}/cards/${encodeURIComponent(cardId)}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
      },
    );

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to update wishlist card");
    }

    return response.json();
  }

  async function addWishlistRule(
    token: string,
    wishlistId: string,
    data: CreateWishlistRuleInput,
  ): Promise<WishlistRuleResponse> {
    const response = await requestHttp(
      `${baseUrl}/wishlists/${encodeURIComponent(wishlistId)}/rules`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
      },
    );

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to add wishlist rule");
    }

    return response.json();
  }

  async function updateWishlistRule(
    token: string,
    wishlistId: string,
    ruleId: string,
    data: UpdateWishlistRuleInput,
  ): Promise<WishlistRuleResponse> {
    const response = await requestHttp(
      `${baseUrl}/wishlists/${encodeURIComponent(wishlistId)}/rules/${encodeURIComponent(ruleId)}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
      },
    );

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to update wishlist rule");
    }

    return response.json();
  }

  async function removeWishlistRule(
    token: string,
    wishlistId: string,
    ruleId: string,
  ): Promise<void> {
    const response = await requestHttp(
      `${baseUrl}/wishlists/${encodeURIComponent(wishlistId)}/rules/${encodeURIComponent(ruleId)}`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    );

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to remove wishlist rule");
    }
  }

  async function removeCardFromWishlist(
    token: string,
    wishlistId: string,
    cardId: string,
  ): Promise<void> {
    const response = await requestHttp(
      `${baseUrl}/wishlists/${encodeURIComponent(wishlistId)}/cards/${encodeURIComponent(cardId)}`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    );

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to remove card from wishlist");
    }
  }
  return {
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
  };
}
