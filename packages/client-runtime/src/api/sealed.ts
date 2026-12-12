import type { ApiTransport } from "../transport";
import type {
  CreateSealedInventoryInput,
  CreateSealedOpeningInput,
  PackOpeningResult,
  RecordOpenedCardSaleInput,
  SealedInventoryResponse,
  SealedLedgerCard,
  SealedOpeningLedger,
  SealedProductResponse,
  UpdateSealedInventoryInput,
  CustomSealedProductInput,
} from "@tcg/api-types";
export type {
  CreateSealedInventoryInput,
  CreateSealedOpeningInput,
  PackOpeningResult,
  RecordOpenedCardSaleInput,
  SealedInventoryResponse,
  SealedLedgerCard,
  SealedOpeningLedger,
  SealedProductResponse,
  UpdateSealedInventoryInput,
  CustomSealedProductInput,
};
export interface SealedOpeningResponse {
  id: string;
  userId: string;
  sealedInventoryId: string;
  openedQuantity: number;
  openedAt: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}
export interface SealedOpenedCardResponse {
  id: string;
  openingId: string;
  collectionId?: string;
  externalId: string;
  tcg: string;
  cardName: string;
  quantity: number;
  status: string;
  realizedProceeds?: number;
  soldAt?: string;
  createdAt: string;
  updatedAt: string;
}

export function makeSealedApi({ baseUrl, request: requestHttp }: ApiTransport) {
  async function authFetch<T>(
    url: string,
    token: string,
    options: RequestInit = {},
  ): Promise<T> {
    const response = await requestHttp(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...options.headers,
      },
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Request failed");
    }

    return response.json() as Promise<T>;
  }

  async function getSealedProducts(
    token: string,
    tcg?: string,
  ): Promise<SealedProductResponse[]> {
    const query = tcg ? `?tcg=${encodeURIComponent(tcg)}` : "";
    return authFetch(`${baseUrl}/sealed/products${query}`, token);
  }

  async function getSealedProduct(
    token: string,
    productId: string,
  ): Promise<SealedProductResponse> {
    return authFetch(
      `${baseUrl}/sealed/products/${encodeURIComponent(productId)}`,
      token,
    );
  }

  async function createCustomSealedProduct(
    token: string,
    input: CustomSealedProductInput,
  ): Promise<SealedProductResponse> {
    return authFetch(`${baseUrl}/sealed/products`, token, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async function updateCustomSealedProduct(
    token: string,
    productId: string,
    input: CustomSealedProductInput,
  ): Promise<SealedProductResponse> {
    return authFetch(`${baseUrl}/sealed/products/${productId}`, token, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  async function deleteCustomSealedProduct(
    token: string,
    productId: string,
  ): Promise<void> {
    const response = await requestHttp(
      `${baseUrl}/sealed/products/${productId}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(
        error.message || "Failed to delete custom sealed product",
      );
    }
  }

  async function simulatePackOpening(
    token: string,
    tcg: string,
    setCode: string,
  ): Promise<PackOpeningResult> {
    return authFetch(`${baseUrl}/sealed/open-pack`, token, {
      method: "POST",
      body: JSON.stringify({ tcg, setCode }),
    });
  }

  async function getSealedInventory(
    token: string,
  ): Promise<SealedInventoryResponse[]> {
    return authFetch(`${baseUrl}/sealed/inventory`, token);
  }

  async function addSealedInventory(
    token: string,
    input: CreateSealedInventoryInput,
  ): Promise<SealedInventoryResponse> {
    return authFetch(`${baseUrl}/sealed/inventory`, token, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async function updateSealedInventory(
    token: string,
    itemId: string,
    input: UpdateSealedInventoryInput,
  ): Promise<SealedInventoryResponse> {
    return authFetch(`${baseUrl}/sealed/inventory/${itemId}`, token, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  async function deleteSealedInventory(
    token: string,
    itemId: string,
  ): Promise<void> {
    const response = await requestHttp(
      `${baseUrl}/sealed/inventory/${itemId}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      },
    );

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Request failed");
    }
  }

  async function getSealedOpenings(
    token: string,
  ): Promise<SealedOpeningLedger[]> {
    return authFetch(`${baseUrl}/sealed/openings`, token);
  }

  async function createSealedOpening(
    token: string,
    itemId: string,
    input: CreateSealedOpeningInput,
  ): Promise<SealedOpeningResponse> {
    return authFetch(`${baseUrl}/sealed/inventory/${itemId}/open`, token, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async function recordOpenedCardSale(
    token: string,
    cardId: string,
    input: RecordOpenedCardSaleInput,
  ): Promise<SealedOpenedCardResponse> {
    return authFetch(`${baseUrl}/sealed/openings/cards/${cardId}/sale`, token, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }
  return {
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
  };
}
