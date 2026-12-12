import type { ApiTransport } from "../transport";
import type {
  Card,
  CardPrintsResponse,
  DiscoverCardsResponse,
  TcgCode,
  TcgSet,
  SearchCardsResponse,
} from "@tcg/api-types";
import { completeSearchCards } from "./search-completeness";
export interface SetsResponse {
  sets: TcgSet[];
  total: number;
}
export interface SetCardsResponse {
  cards: Card[];
  total: number;
}

type SearchOptions = {
  query: string;
  tcg?: TcgCode;
  unique?: "prints" | "cards";
  limit?: number;
};

export function makeCardsApi({ baseUrl, request: requestHttp }: ApiTransport) {
  async function searchCards(
    token: string,
    query: string,
    tcg?: TcgCode,
  ): Promise<Card[]> {
    const params = new URLSearchParams({ query });
    if (tcg) params.set("tcg", tcg);
    const response = await requestHttp(
      `${baseUrl}/cards/search?${params.toString()}`,
      {
        headers: authHeaders(token),
        credentials: "include",
      },
    );
    const payload = await readJson<SearchCardsResponse>(
      response,
      "Failed to search cards",
    );
    return completeSearchCards(payload);
  }

  /**
   * Exhaustive name search: every printing matching a name rather than the
   * capped preview page {@link searchCards} returns.
   */
  async function searchAllCards(
    token: string,
    options: SearchOptions,
  ): Promise<Card[]> {
    return completeSearchCards(await searchResult(token, options));
  }

  async function searchResult(
    token: string | null | undefined,
    options: SearchOptions,
    init?: RequestInit,
  ): Promise<SearchCardsResponse> {
    const params = new URLSearchParams({ query: options.query });
    if (options.tcg) params.set("tcg", options.tcg);
    if (options.unique) params.set("unique", options.unique);
    if (options.limit) params.set("limit", String(options.limit));
    const response = await requestHttp(
      `${baseUrl}/cards/search/all?${params.toString()}`,
      {
        ...init,
        headers: token ? authHeaders(token) : {},
        credentials: "include",
      },
    );
    const payload = await readJson<SearchCardsResponse>(
      response,
      "Failed to search cards",
    );
    return payload;
  }

  async function discover(options: {
    token?: string | null;
    tcg?: string;
    count?: number;
  }): Promise<DiscoverCardsResponse> {
    const params = new URLSearchParams({ count: String(options.count ?? 6) });
    if (options.tcg) params.set("tcg", options.tcg);
    const response = await requestHttp(`${baseUrl}/cards/discover?${params}`, {
      headers: options.token ? authHeaders(options.token) : {},
      credentials: "include",
    });
    return readJson(response, "Failed to discover cards");
  }

  async function cardDetails<T>(
    tcg: string,
    cardId: string,
    token: string | null | undefined,
    prints: boolean,
    init?: RequestInit,
  ): Promise<T> {
    const response = await requestHttp(
      `${baseUrl}/cards/${encodeURIComponent(tcg)}/${encodeURIComponent(cardId)}${prints ? "/prints" : ""}`,
      {
        ...init,
        headers: token ? authHeaders(token) : {},
        credentials: "include",
      },
    );
    return readJson(response, "Failed to load card");
  }

  async function getPrints(
    tcg: string,
    id: string,
    token?: string | null,
    init?: RequestInit,
  ) {
    return cardDetails<CardPrintsResponse>(tcg, id, token, true, init);
  }
  async function getCard(
    tcg: string,
    id: string,
    token?: string | null,
    init?: RequestInit,
  ) {
    return (await cardDetails<{ card: Card }>(tcg, id, token, false, init))
      .card;
  }

  async function searchCardsByArtist(
    token: string,
    options: {
      artist: string;
      tcg?: TcgCode;
      unique?: "prints" | "cards";
      limit?: number;
    },
  ): Promise<Card[]> {
    const params = new URLSearchParams({ artist: options.artist });
    if (options.tcg) params.set("tcg", options.tcg);
    if (options.unique) params.set("unique", options.unique);
    if (options.limit) params.set("limit", String(options.limit));
    const response = await requestHttp(
      `${baseUrl}/cards/search/artist?${params.toString()}`,
      { headers: authHeaders(token), credentials: "include" },
    );
    const payload = await readJson<SetCardsResponse>(
      response,
      "Failed to search cards by artist",
    );
    return payload.cards;
  }

  async function searchCardsByCollectionTag(
    token: string,
    options: { tag: string; tcg: TcgCode; limit?: number },
  ): Promise<Card[]> {
    const params = new URLSearchParams({ tag: options.tag, tcg: options.tcg });
    if (options.limit) params.set("limit", String(options.limit));
    const response = await requestHttp(
      `${baseUrl}/cards/search/tag?${params.toString()}`,
      { headers: authHeaders(token), credentials: "include" },
    );
    const payload = await readJson<SetCardsResponse>(
      response,
      "Failed to search collection cards",
    );
    return payload.cards;
  }

  function authHeaders(token: string): HeadersInit {
    return {
      Authorization: `Bearer ${token}`,
    };
  }

  async function readJson<T>(response: Response, fallback: string): Promise<T> {
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || fallback);
    }
    return response.json() as Promise<T>;
  }

  async function getSets(token: string, tcg?: TcgCode): Promise<TcgSet[]> {
    const params = new URLSearchParams();
    if (tcg) params.set("tcg", tcg);
    const suffix = params.size ? `?${params.toString()}` : "";
    const response = await requestHttp(`${baseUrl}/cards/sets${suffix}`, {
      headers: authHeaders(token),
      credentials: "include",
    });
    const payload = await readJson<SetsResponse>(
      response,
      "Failed to load sets",
    );
    return payload.sets;
  }

  async function getSetCards(
    token: string,
    tcg: TcgCode,
    setCode: string,
  ): Promise<Card[]> {
    const response = await requestHttp(
      `${baseUrl}/cards/sets/${encodeURIComponent(tcg)}/${encodeURIComponent(setCode)}`,
      {
        headers: authHeaders(token),
        credentials: "include",
      },
    );
    const payload = await readJson<SetCardsResponse>(
      response,
      "Failed to load set cards",
    );
    return payload.cards;
  }
  return {
    searchCards,
    searchAllCards,
    searchResult,
    discover,
    getPrints,
    getCard,
    searchCardsByArtist,
    searchCardsByCollectionTag,
    getSets,
    getSetCards,
  };
}
