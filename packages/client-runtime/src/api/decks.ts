import type { ApiTransport } from "../transport";
import type {
  DeckResponse,
  DeckAnalysis,
  DeckValidationResult,
  DeckImportResult,
  CreateDeckInput,
  UpdateDeckInput,
  AddDeckCardInput,
  UpdateDeckCardInput,
  ImportDeckInput,
  ValidateDeckInput,
  DeckOwnershipResult,
  YdkExportResult,
} from "@tcg/api-types";
export type {
  DeckResponse,
  DeckAnalysis,
  DeckValidationResult,
  DeckImportResult,
  DeckOwnershipResult,
  YdkExportResult,
};
export interface DeckCheckoutAllocation {
  id: string;
  deckCardId: string;
  collectionEntryId: string;
  quantity: number;
  containerId?: string;
  compartmentId?: string;
  slotIndex?: number;
  refilledAt?: string;
}
export interface DeckCheckoutSession {
  id: string;
  deckId: string;
  status: "checked_out" | "checked_in";
  note?: string;
  checkedOutAt: string;
  checkedInAt?: string;
  allocations: DeckCheckoutAllocation[];
}

export function makeDecksApi({ baseUrl, request: requestHttp }: ApiTransport) {
  async function authFetch(
    url: string,
    token: string,
    options: RequestInit = {},
  ) {
    const res = await requestHttp(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...options.headers,
      },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || "Request failed");
    }
    return res.status === 204 ? null : res.json();
  }

  async function getDecks(token: string): Promise<DeckResponse[]> {
    return authFetch(`${baseUrl}/decks`, token);
  }

  async function getDeck(token: string, deckId: string): Promise<DeckResponse> {
    return authFetch(`${baseUrl}/decks/${deckId}`, token);
  }

  async function createDeck(
    token: string,
    input: CreateDeckInput,
  ): Promise<DeckResponse> {
    return authFetch(`${baseUrl}/decks`, token, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async function updateDeck(
    token: string,
    deckId: string,
    input: UpdateDeckInput,
  ): Promise<DeckResponse> {
    return authFetch(`${baseUrl}/decks/${deckId}`, token, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  async function deleteDeck(token: string, deckId: string): Promise<void> {
    await authFetch(`${baseUrl}/decks/${deckId}`, token, {
      method: "DELETE",
    });
  }

  async function addCardToDeck(
    token: string,
    deckId: string,
    input: AddDeckCardInput,
  ) {
    return authFetch(`${baseUrl}/decks/${deckId}/cards`, token, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async function updateDeckCard(
    token: string,
    deckId: string,
    cardId: string,
    input: UpdateDeckCardInput,
  ) {
    return authFetch(`${baseUrl}/decks/${deckId}/cards/${cardId}`, token, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  async function removeDeckCard(
    token: string,
    deckId: string,
    cardId: string,
  ): Promise<void> {
    await authFetch(`${baseUrl}/decks/${deckId}/cards/${cardId}`, token, {
      method: "DELETE",
    });
  }

  async function getDeckAnalysis(
    token: string,
    deckId: string,
  ): Promise<DeckAnalysis> {
    return authFetch(`${baseUrl}/decks/${deckId}/analysis`, token);
  }

  async function validateDeck(
    token: string,
    deckId: string,
    input: ValidateDeckInput = {},
  ): Promise<DeckValidationResult> {
    return authFetch(`${baseUrl}/decks/${deckId}/validate`, token, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async function getDeckOwnership(
    token: string,
    deckId: string,
  ): Promise<DeckOwnershipResult> {
    return authFetch(`${baseUrl}/decks/${deckId}/ownership`, token);
  }

  async function exportDeckYdk(
    token: string,
    deckId: string,
  ): Promise<YdkExportResult> {
    return authFetch(`${baseUrl}/decks/${deckId}/ydk`, token);
  }

  async function importDeck(
    token: string,
    input: ImportDeckInput,
  ): Promise<DeckImportResult> {
    return authFetch(`${baseUrl}/decks/import`, token, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async function getActiveDeckCheckout(
    token: string,
    deckId: string,
  ): Promise<DeckCheckoutSession | null> {
    return authFetch(`${baseUrl}/decks/${deckId}/checkout`, token);
  }

  async function checkoutDeck(
    token: string,
    deckId: string,
    note?: string,
  ): Promise<DeckCheckoutSession> {
    return authFetch(`${baseUrl}/decks/${deckId}/checkout`, token, {
      method: "POST",
      body: JSON.stringify({ note: note?.trim() || undefined }),
    });
  }

  async function checkinDeck(
    token: string,
    deckId: string,
  ): Promise<DeckCheckoutSession> {
    return authFetch(`${baseUrl}/decks/${deckId}/checkin`, token, {
      method: "POST",
    });
  }
  return {
    getDecks,
    getDeck,
    createDeck,
    updateDeck,
    deleteDeck,
    addCardToDeck,
    updateDeckCard,
    removeDeckCard,
    getDeckAnalysis,
    validateDeck,
    getDeckOwnership,
    exportDeckYdk,
    importDeck,
    getActiveDeckCheckout,
    checkoutDeck,
    checkinDeck,
  };
}
