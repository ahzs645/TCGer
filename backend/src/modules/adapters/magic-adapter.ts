import { requestExternal } from '../../utils/service-runtime';
import { env } from '../../config/env';
import type { TcgSet } from '@tcg/api-types';
import {
  CardArtistSearchOptions,
  CardDTO,
  CardNameSearchOptions,
  CardPrintsResult,
  TcgAdapter
} from './types';

const API_ROOT = env.SCRYFALL_API_BASE_URL.replace(/\/+$/, '');
const BASE_URL = `${API_ROOT}/cards`;
const isRemoteScryfall = /scryfall\.(io|com)$/i.test(new URL(API_ROOT).hostname);
const DEFAULT_REQUEST_DELAY_MS = isRemoteScryfall ? 120 : 0;
const configuredDelay = Number.parseInt(process.env.SCRYFALL_MIN_DELAY_MS ?? '', 10);
const MIN_REQUEST_DELAY_MS = Number.isFinite(configuredDelay) && configuredDelay >= 0 ? configuredDelay : DEFAULT_REQUEST_DELAY_MS;

let rateLimitChain: Promise<void> = Promise.resolve();
let nextAllowedRequestTime = 0;

function sleep(duration: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, duration);
  });
}

async function rateLimitedFetch(input: string, init?: RequestInit): Promise<Response> {
  const waitPromise = rateLimitChain.then(async () => {
    const now = Date.now();
    const wait = Math.max(0, nextAllowedRequestTime - now);
    if (wait > 0) {
      await sleep(wait);
    }
    nextAllowedRequestTime = Date.now() + MIN_REQUEST_DELAY_MS;
  });

  rateLimitChain = waitPromise.catch(() => {});
  await waitPromise;

  const headers = new Headers(init?.headers);
  headers.set('User-Agent', 'TCGer/0.1 (https://tcger.ahmadjalil.com)');
  headers.set('Accept', 'application/json');
  return requestExternal(input, { ...init, headers });
}

interface ScryfallSearchResponse {
  data: ScryfallCard[];
  has_more?: boolean; // eslint-disable-line camelcase
  next_page?: string; // eslint-disable-line camelcase
}

interface ScryfallCard {
  id: string;
  name: string;
  set: string;
  set_name: string; // eslint-disable-line camelcase
  oracle_id?: string; // eslint-disable-line camelcase
  prints_search_uri?: string; // eslint-disable-line camelcase
  released_at?: string; // eslint-disable-line camelcase
  collector_number?: string; // eslint-disable-line camelcase
  rarity?: string;
  image_uris?: {
    small?: string;
    normal?: string;
    large?: string;
  };
  card_faces?: Array<{
    name?: string;
    image_uris?: {
      small?: string;
      normal?: string;
      large?: string;
    };
    mana_cost?: string; // eslint-disable-line camelcase
    type_line?: string; // eslint-disable-line camelcase
    oracle_text?: string; // eslint-disable-line camelcase
    power?: string;
    toughness?: string;
  }>;
  mana_cost?: string; // eslint-disable-line camelcase
  type_line?: string; // eslint-disable-line camelcase
  oracle_text?: string; // eslint-disable-line camelcase
  colors?: string[];
  power?: string;
  toughness?: string;
  artist?: string;
  prices?: {
    usd?: string;
    usd_foil?: string; // eslint-disable-line camelcase
    usd_etched?: string; // eslint-disable-line camelcase
  };
}

export class MagicAdapter implements TcgAdapter {
  readonly game = 'magic' as const;

  async searchCards(query: string): Promise<CardDTO[]> {
    const trimmedQuery = query.trim();
    const searchQuery = trimmedQuery || 'type:creature';
    const url = new URL(`${BASE_URL}/search`);
    url.searchParams.set('q', searchQuery);
    url.searchParams.set('order', 'name');
    url.searchParams.set('unique', 'cards');
    url.searchParams.set('dir', 'asc');

    try {
      const response = await rateLimitedFetch(url.toString());
      if (response.status === 404) return [];
      if (!response.ok) {
        throw Object.assign(new Error('Magic card search is temporarily unavailable. Try again.'), { status: 503, code: 'CARD_SEARCH_UNAVAILABLE' });
      }
      const payload = (await response.json()) as ScryfallSearchResponse;
      if (!payload?.data?.length) {
        return [];
      }
      return payload.data.slice(0, 20).map((card) => this.mapCard(card));
    } catch (error) {
      console.error('MagicAdapter.searchCards error', error);
      throw Object.assign(new Error('Magic card search is temporarily unavailable. Try again.'), { status: 503, code: 'CARD_SEARCH_UNAVAILABLE' });
    }
  }

  async fetchCardsByName(name: string, options: CardNameSearchOptions): Promise<CardDTO[]> {
    const trimmed = name.trim();
    if (!trimmed) {
      return [];
    }

    const url = new URL(`${BASE_URL}/search`);
    // Scryfall's bare name filter is a substring match, so quoting the term is
    // enough to pull "Darkrai", "Darkrai, Enigma of Nightmares", and so on.
    url.searchParams.set('q', `name:"${trimmed.replace(/"/g, '')}"`);
    url.searchParams.set('order', 'released');
    url.searchParams.set('unique', options.includeAllPrintings ? 'prints' : 'cards');
    url.searchParams.set('dir', 'desc');

    const collected: ScryfallCard[] = [];
    let nextPageUrl: string | undefined = url.toString();

    try {
      while (nextPageUrl && collected.length < options.limit) {
        const response: Response = await rateLimitedFetch(nextPageUrl);
        if (response.status === 404) {
          // Scryfall returns 404 for a search with no matches.
          break;
        }
        if (!response.ok) {
          throw new Error(`Scryfall name search failed: ${response.status}`);
        }
        const payload = (await response.json()) as ScryfallSearchResponse;
        collected.push(...(payload.data ?? []));
        nextPageUrl = payload.has_more && payload.next_page ? payload.next_page : undefined;
      }
    } catch (error) {
      console.error('MagicAdapter.fetchCardsByName error', error);
      throw Object.assign(new Error('Magic card search is temporarily unavailable. Try again.'), { status: 503, code: 'CARD_SEARCH_UNAVAILABLE' });
    }

    return collected.slice(0, options.limit).map((card) => this.mapCard(card));
  }

  async fetchCardsByArtist(
    artist: string,
    options: CardArtistSearchOptions
  ): Promise<CardDTO[]> {
    const trimmed = artist.trim();
    if (!trimmed) return [];

    const url = new URL(`${BASE_URL}/search`);
    url.searchParams.set('q', `artist:"${trimmed.replace(/"/g, '')}"`);
    url.searchParams.set('order', 'released');
    url.searchParams.set('unique', options.includeAllPrintings ? 'prints' : 'art');
    url.searchParams.set('dir', 'desc');
    const collected: ScryfallCard[] = [];
    let nextPageUrl: string | undefined = url.toString();

    try {
      while (nextPageUrl && collected.length < options.limit) {
        const response = await rateLimitedFetch(nextPageUrl);
        if (response.status === 404) break;
        if (!response.ok) {
          throw new Error(`Scryfall artist search failed: ${response.status}`);
        }
        const payload = (await response.json()) as ScryfallSearchResponse;
        collected.push(...(payload.data ?? []));
        nextPageUrl = payload.has_more && payload.next_page ? payload.next_page : undefined;
      }
    } catch (error) {
      console.error('MagicAdapter.fetchCardsByArtist error', error);
    }

    return collected.slice(0, options.limit).map((card) => this.mapCard(card));
  }

  async fetchCardById(externalId: string): Promise<CardDTO | null> {
    const trimmedId = externalId.trim();
    if (!trimmedId) {
      return null;
    }

    try {
      const response = await rateLimitedFetch(`${BASE_URL}/${trimmedId}`);
      if (!response.ok) {
        return null;
      }
      const payload = (await response.json()) as ScryfallCard;
      return this.mapCard(payload);
    } catch (error) {
      console.error('MagicAdapter.fetchCardById error', error);
      return null;
    }
  }

  async fetchCardPrints(externalId: string): Promise<CardPrintsResult> {
    const trimmedId = externalId.trim();
    if (!trimmedId) {
      return { mode: 'simple', prints: [], total: 0 };
    }

    try {
      const cardResponse = await rateLimitedFetch(`${BASE_URL}/${trimmedId}`);
      if (!cardResponse.ok) {
        throw new Error(`Scryfall card fetch failed: ${cardResponse.status}`);
      }

      const cardData = (await cardResponse.json()) as ScryfallCard;
      const printsSearchUri =
        cardData.prints_search_uri ??
        (cardData.oracle_id
          ? `${BASE_URL}/search?order=released&unique=prints&q=oracleid%3A${cardData.oracle_id}`
          : undefined);

      if (!printsSearchUri) {
        const single = this.mapCard(cardData);
        return { mode: 'simple', prints: [single], total: 1 };
      }

      const prints: ScryfallCard[] = [];
      let nextPageUrl: string | undefined = printsSearchUri;

      while (nextPageUrl) {
        const response = await rateLimitedFetch(nextPageUrl);
        if (!response.ok) {
          throw new Error(`Scryfall prints fetch failed: ${response.status}`);
        }
        const payload = (await response.json()) as ScryfallSearchResponse;
        prints.push(...(payload.data ?? []));
        nextPageUrl = payload.has_more && payload.next_page ? payload.next_page : undefined;
      }

      if (!prints.length) {
        const single = this.mapCard(cardData);
        return { mode: 'simple', prints: [single], total: 1 };
      }

      const sorted = [...prints].sort((a, b) => {
        const left = a.released_at ? Date.parse(a.released_at) : 0;
        const right = b.released_at ? Date.parse(b.released_at) : 0;
        return right - left;
      });

      const mapped = sorted.map((card) => this.mapCard(card));
      return { mode: 'simple', prints: mapped, total: mapped.length };
    } catch (error) {
      console.error('MagicAdapter.fetchCardPrints error', error);
      return { mode: 'simple', prints: [], total: 0 };
    }
  }

  async fetchSets(): Promise<TcgSet[]> {
    try {
      const response = await rateLimitedFetch(`${API_ROOT}/sets`);
      if (!response.ok) {
        throw new Error(`Scryfall sets fetch failed: ${response.status}`);
      }
      const payload = (await response.json()) as { data: Array<{
        code: string;
        name: string;
        released_at?: string;
        card_count?: number;
        icon_svg_uri?: string;
        set_type?: string;
      }> };

      return (payload.data ?? [])
        .filter((s) => s.set_type === 'expansion' || s.set_type === 'core' || s.set_type === 'masters' || s.set_type === 'draft_innovation')
        .map((s) => ({
          code: s.code,
          name: s.name,
          tcg: this.game,
          releaseDate: s.released_at,
          totalCards: s.card_count,
          iconUrl: s.icon_svg_uri,
          logoUrl: s.icon_svg_uri
        }))
        .sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? ''));
    } catch (error) {
      console.error('MagicAdapter.fetchSets error', error);
      return [];
    }
  }

  async fetchSetCards(setCode: string): Promise<CardDTO[]> {
    try {
      const url = new URL(`${BASE_URL}/search`);
      url.searchParams.set('q', `set:${setCode}`);
      url.searchParams.set('order', 'set');
      url.searchParams.set('unique', 'cards');

      const allCards: ScryfallCard[] = [];
      let nextPageUrl: string | undefined = url.toString();

      while (nextPageUrl) {
        const response = await rateLimitedFetch(nextPageUrl);
        if (!response.ok) break;
        const payload = (await response.json()) as ScryfallSearchResponse;
        allCards.push(...(payload.data ?? []));
        nextPageUrl = payload.has_more && payload.next_page ? payload.next_page : undefined;
        // Limit to prevent excessive requests
        if (allCards.length >= 500) break;
      }

      return allCards.map((card) => this.mapCard(card));
    } catch (error) {
      console.error('MagicAdapter.fetchSetCards error', error);
      return [];
    }
  }

  private mapCard(card: ScryfallCard): CardDTO {
    const face = card.card_faces?.[0];
    const image = card.image_uris ?? face?.image_uris ?? {};
    const symbolUrl = card.set ? `https://svgs.scryfall.io/sets/${card.set}.svg` : undefined;
    const priceUsd = card.prices?.usd ? Number.parseFloat(card.prices.usd) : undefined;
    const foilPriceUsd = card.prices?.usd_foil
      ? Number.parseFloat(card.prices.usd_foil)
      : undefined;
    const etchedPriceUsd = card.prices?.usd_etched
      ? Number.parseFloat(card.prices.usd_etched)
      : undefined;

    return {
      id: card.id,
      tcg: this.game,
      name: card.name,
      setCode: card.set,
      setName: card.set_name,
      rarity: card.rarity,
      collectorNumber: card.collector_number,
      releasedAt: card.released_at,
      imageUrl: image.large ?? image.normal ?? image.small,
      imageUrlSmall: image.small ?? image.normal ?? image.large,
      setSymbolUrl: symbolUrl,
      setLogoUrl: symbolUrl,
      attributes: {
        mana_cost: card.mana_cost ?? face?.mana_cost,
        type_line: card.type_line ?? face?.type_line,
        oracle_text: card.oracle_text ?? face?.oracle_text,
        colors: card.colors,
        power: card.power ?? face?.power,
        toughness: card.toughness ?? face?.toughness,
        artist: card.artist,
        price_usd: priceUsd,
        price_usd_foil: foilPriceUsd,
        price_usd_etched: etchedPriceUsd
      }
    };
  }

  private buildFallback(query: string): CardDTO {
    return {
      id: 'b0faa7f2-b547-42c4-a810-839da50dadfe',
      tcg: this.game,
      name: query ? `Black Lotus (${query})` : 'Black Lotus',
      setCode: 'lea',
      setName: 'Limited Edition Alpha',
      rarity: 'Rare',
      imageUrl: 'https://cards.scryfall.io/large/front/b/0/b0faa7f2-b547-42c4-a810-839da50dadfe.jpg?1559591477',
      imageUrlSmall: 'https://cards.scryfall.io/small/front/b/0/b0faa7f2-b547-42c4-a810-839da50dadfe.jpg?1559591477',
      setSymbolUrl: 'https://svgs.scryfall.io/sets/lea.svg',
      attributes: {
        mana_cost: '{0}',
        type_line: 'Artifact',
        oracle_text: '{T}, Sacrifice Black Lotus: Add three mana of any one color.',
        artist: 'Christopher Rush'
      }
    };
  }
}
