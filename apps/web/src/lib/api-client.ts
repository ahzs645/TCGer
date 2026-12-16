import { installedCardPrints } from "@/lib/game-packages/game-package-client";
import { sessionTransport } from "@/lib/api/transport";
import { makeCardsApi } from "@tcg/client-runtime/api/cards";
import { completeSearchCards } from "@/lib/api/search-completeness";
import type {
  Card,
  CardPrintsResponse,
  SearchCardsResponse,
  DiscoverCardsResponse,
  TcgCode,
} from "@/types/card";

const cards = makeCardsApi(sessionTransport);
const revalidate: RequestInit = { next: { revalidate: 30 } };

export async function searchCardsApi(params: {
  query: string;
  tcg?: TcgCode | "all";
  token?: string | null;
}): Promise<Card[]> {
  return completeSearchCards(await searchCardsResultApi(params));
}

export async function searchCardsResultApi(params: {
  query: string;
  tcg?: TcgCode | "all";
  token?: string | null;
}): Promise<SearchCardsResponse> {
  const { query, tcg, token } = params;
  return cards.searchResult(
    token,
    {
      query,
      tcg: tcg === "all" ? undefined : tcg,
      unique: "prints",
      limit: 1000,
    },
    revalidate,
  );
}

export async function discoverCardsApi(params: {
  tcg?: TcgCode | "all";
  count?: number;
  token?: string | null;
}): Promise<DiscoverCardsResponse> {
  return cards.discover(params);
}

export async function fetchCardPrintsApi(params: {
  tcg: TcgCode;
  cardId: string;
  packageId?: string;
  token?: string | null;
}): Promise<CardPrintsResponse> {
  const { tcg, cardId, token } = params;
  if (typeof indexedDB !== "undefined") {
    const prints = await installedCardPrints(tcg, cardId, params.packageId);
    if (prints)
      return {
        mode: "simple",
        total: prints.length,
        prints: prints.map((card) => ({
          ...card,
          tcg,
          dexEntries: card.dexEntries?.map((entry) => ({
            ...entry,
            name: entry.name ?? `#${entry.number}`,
          })),
        })),
      };
  }
  return cards.getPrints(tcg, cardId, token, revalidate);
}

export async function fetchCardByIdApi(params: {
  tcg: TcgCode;
  cardId: string;
  token?: string | null;
}): Promise<Card> {
  const { tcg, cardId, token } = params;
  return cards.getCard(tcg, cardId, token, revalidate);
}
