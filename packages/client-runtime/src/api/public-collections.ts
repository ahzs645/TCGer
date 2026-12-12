import type { ApiTransport } from "../transport";
export interface PublicCollectionCard {
  name: string;
  tcg: string;
  setName?: string;
  rarity?: string;
  imageUrl?: string;
  quantity: number;
  condition?: string;
}
export interface PublicCollection {
  name: string;
  description?: string;
  owner: string;
  cardCount: number;
  cards: PublicCollectionCard[];
}

export function makePublicCollectionsApi({
  baseUrl,
  request: requestHttp,
}: ApiTransport) {
  async function getPublicCollection(
    shareToken: string,
  ): Promise<PublicCollection> {
    const response = await requestHttp(
      `${baseUrl}/public/collections/${encodeURIComponent(shareToken)}`,
      { cache: "no-store" },
    );
    if (!response.ok) {
      throw new Error(
        response.status === 404
          ? "This shared binder is private or no longer exists."
          : "Failed to load shared binder.",
      );
    }
    return response.json();
  }
  return { getPublicCollection };
}
