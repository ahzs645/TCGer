import type { ApiTransport } from "../transport";
import type {
  CatalogCorrection,
  CreateCatalogCorrectionInput,
  TcgCode,
} from "@tcg/api-types";

export function makeCatalogCorrectionsApi({
  baseUrl,
  request: requestHttp,
}: ApiTransport) {
  async function responseJson<T>(response: Response): Promise<T> {
    if (!response.ok) {
      const error = (await response.json().catch(() => null)) as {
        message?: string;
      } | null;
      throw new Error(error?.message ?? "Catalog correction request failed");
    }
    return response.json() as Promise<T>;
  }

  function headers(token: string): HeadersInit {
    return {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
  }

  async function getCatalogCorrections(
    token: string,
    tcg?: TcgCode,
  ): Promise<CatalogCorrection[]> {
    const query = tcg ? `?tcg=${encodeURIComponent(tcg)}` : "";
    return responseJson(
      await requestHttp(`${baseUrl}/catalog-corrections${query}`, {
        headers: headers(token),
        credentials: "include",
      }),
    );
  }

  async function getCatalogCorrectionHistory(
    token: string,
    limit = 50,
  ): Promise<CatalogCorrection[]> {
    return responseJson(
      await requestHttp(
        `${baseUrl}/catalog-corrections/history?limit=${Math.min(200, Math.max(1, limit))}`,
        { headers: headers(token), credentials: "include" },
      ),
    );
  }

  async function createCatalogCorrection(
    token: string,
    input: CreateCatalogCorrectionInput,
  ): Promise<CatalogCorrection> {
    return responseJson(
      await requestHttp(`${baseUrl}/catalog-corrections`, {
        method: "POST",
        headers: headers(token),
        credentials: "include",
        body: JSON.stringify(input),
      }),
    );
  }

  async function rollbackCatalogCorrection(
    token: string,
    correctionId: string,
  ): Promise<CatalogCorrection> {
    return responseJson(
      await requestHttp(
        `${baseUrl}/catalog-corrections/${encodeURIComponent(correctionId)}/rollback`,
        {
          method: "POST",
          headers: headers(token),
          credentials: "include",
          body: JSON.stringify({}),
        },
      ),
    );
  }
  return {
    getCatalogCorrections,
    getCatalogCorrectionHistory,
    createCatalogCorrection,
    rollbackCatalogCorrection,
  };
}
