import type { ApiTransport } from "../transport";
import type {
  CollectionTag,
  CollectionCardCopy,
  CollectionCard,
  Binder,
  CreateBinderInput,
  UpdateBinderInput,
  AddCardInput,
  UpdateCardInput,
  CollectionTagResponse,
  CreateTagInput,
  CollectionImportOptions,
  CollectionImportPreview,
  CollectionImportResult,
  CollectionImportRequest,
  CollectionMutationHistoryResponse,
  UndoCollectionMutationResult,
  BulkAddPreview,
  BulkAddRequest,
  BulkAddResult,
  BinderShareLink,
  CreateBinderShareLinkInput,
} from "@tcg/api-types";
export interface CollectionsViewerContext {
  id: string;
  email: string;
  username?: string | null;
}
// Re-export shared types with frontend naming convention
export type {
  CollectionTag,
  CollectionCardCopy,
  CollectionCard,
  CollectionTagResponse,
  CreateTagInput,
  CollectionImportOptions,
  CollectionImportPreview,
  CollectionImportResult,
  CollectionMutationAuditEntry,
  CollectionMutationHistoryResponse,
  UndoCollectionMutationResult,
  BulkAddPreview,
  BulkAddRequest,
  BulkAddResult,
  BinderShareLink,
  CreateBinderShareLinkInput,
} from "@tcg/api-types";
// Frontend uses "Collection" terminology; backend uses "Binder"
export type Collection = Binder;
export type CreateCollectionInput = CreateBinderInput;
export type UpdateCollectionInput = UpdateBinderInput;
export type AddCardToCollectionInput = AddCardInput;
export type UpdateCollectionCardInput = UpdateCardInput;
export const LIBRARY_COLLECTION_ID = "__library__";
export function serializeCollectionImportRequest(
  input: CollectionImportRequest,
): string {
  return JSON.stringify(input);
}

export function makeCollectionsApi({
  baseUrl,
  request: requestHttp,
}: ApiTransport) {
  function buildHeaders(
    token: string,
    _viewer?: CollectionsViewerContext | null,
    includeJson = true,
  ): HeadersInit {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    };

    if (includeJson) {
      headers["Content-Type"] = "application/json";
    }

    return headers;
  }

  async function getCollections(
    token: string,
    viewer?: CollectionsViewerContext | null,
  ): Promise<Collection[]> {
    const response = await requestHttp(`${baseUrl}/collections`, {
      headers: buildHeaders(token, viewer),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to fetch collections");
    }

    return response.json();
  }

  async function createCollection(
    token: string,
    data: CreateCollectionInput,
    viewer?: CollectionsViewerContext | null,
  ): Promise<Collection> {
    const response = await requestHttp(`${baseUrl}/collections`, {
      method: "POST",
      headers: buildHeaders(token, viewer),
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to create collection");
    }

    return response.json();
  }

  async function updateCollection(
    token: string,
    collectionId: string,
    data: UpdateCollectionInput,
    viewer?: CollectionsViewerContext | null,
  ): Promise<Collection> {
    const response = await requestHttp(
      `${baseUrl}/collections/${encodeURIComponent(collectionId)}`,
      {
        method: "PATCH",
        headers: buildHeaders(token, viewer),
        body: JSON.stringify(data),
      },
    );

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to update collection");
    }

    return response.json();
  }

  async function deleteCollection(
    token: string,
    collectionId: string,
    viewer?: CollectionsViewerContext | null,
  ): Promise<void> {
    const response = await requestHttp(
      `${baseUrl}/collections/${encodeURIComponent(collectionId)}`,
      {
        method: "DELETE",
        headers: buildHeaders(token, viewer, false),
      },
    );

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to delete collection");
    }
  }

  async function getBinderShareLinks(
    token: string,
    collectionId: string,
    viewer?: CollectionsViewerContext | null,
  ): Promise<BinderShareLink[]> {
    const response = await requestHttp(
      `${baseUrl}/collections/${encodeURIComponent(collectionId)}/share-links`,
      { headers: buildHeaders(token, viewer, false) },
    );
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to load share links");
    }
    return response.json();
  }

  async function createBinderShareLink(
    token: string,
    collectionId: string,
    input: CreateBinderShareLinkInput,
    viewer?: CollectionsViewerContext | null,
  ): Promise<BinderShareLink> {
    const response = await requestHttp(
      `${baseUrl}/collections/${encodeURIComponent(collectionId)}/share-links`,
      {
        method: "POST",
        headers: buildHeaders(token, viewer),
        body: JSON.stringify(input),
      },
    );
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to create share link");
    }
    return response.json();
  }

  async function revokeBinderShareLink(
    token: string,
    collectionId: string,
    linkId: string,
    viewer?: CollectionsViewerContext | null,
  ): Promise<void> {
    const response = await requestHttp(
      `${baseUrl}/collections/${encodeURIComponent(collectionId)}/share-links/${encodeURIComponent(linkId)}`,
      { method: "DELETE", headers: buildHeaders(token, viewer, false) },
    );
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to revoke share link");
    }
  }

  async function addCardToCollection(
    token: string,
    collectionId: string,
    data: AddCardToCollectionInput,
    viewer?: CollectionsViewerContext | null,
  ): Promise<void> {
    if (collectionId === LIBRARY_COLLECTION_ID) {
      const response = await requestHttp(`${baseUrl}/collections/cards`, {
        method: "POST",
        headers: buildHeaders(token, viewer),
        body: JSON.stringify(data),
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.message || "Failed to add card to collection");
      }
      await response.json().catch(() => null);
      return;
    }

    const response = await requestHttp(
      `${baseUrl}/collections/${encodeURIComponent(collectionId)}/cards`,
      {
        method: "POST",
        headers: buildHeaders(token, viewer),
        body: JSON.stringify(data),
      },
    );

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to add card to collection");
    }
    await response.json().catch(() => null);
  }

  async function removeCardFromCollection(
    token: string,
    collectionId: string,
    cardId: string,
    viewer?: CollectionsViewerContext | null,
  ): Promise<void> {
    const response = await requestHttp(
      `${baseUrl}/collections/${encodeURIComponent(collectionId)}/cards/${encodeURIComponent(cardId)}`,
      {
        method: "DELETE",
        headers: buildHeaders(token, viewer, false),
      },
    );

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to remove card from collection");
    }
  }

  async function getCollectionMutationHistory(
    token: string,
    viewer?: CollectionsViewerContext | null,
    limit = 50,
  ): Promise<CollectionMutationHistoryResponse> {
    const params = new URLSearchParams({
      limit: String(Math.min(100, Math.max(1, limit))),
    });
    const response = await requestHttp(
      `${baseUrl}/collections/history?${params.toString()}`,
      { headers: buildHeaders(token, viewer, false) },
    );
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to fetch collection history");
    }
    return response.json();
  }

  async function undoCollectionMutation(
    token: string,
    auditId: string,
    idempotencyKey: string,
    viewer?: CollectionsViewerContext | null,
  ): Promise<UndoCollectionMutationResult> {
    const response = await requestHttp(
      `${baseUrl}/collections/history/${encodeURIComponent(auditId)}/undo`,
      {
        method: "POST",
        headers: buildHeaders(token, viewer),
        body: JSON.stringify({ idempotencyKey }),
      },
    );
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to undo collection mutation");
    }
    return response.json();
  }

  async function updateCollectionCard(
    token: string,
    binderId: string,
    cardId: string,
    data: UpdateCollectionCardInput,
    viewer?: CollectionsViewerContext | null,
  ): Promise<CollectionCard> {
    const response = await requestHttp(
      `${baseUrl}/collections/${encodeURIComponent(binderId)}/cards/${encodeURIComponent(cardId)}`,
      {
        method: "PATCH",
        headers: buildHeaders(token, viewer),
        body: JSON.stringify(data),
      },
    );

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to update card in collection");
    }

    return response.json();
  }

  async function getTags(
    token: string,
    viewer?: CollectionsViewerContext | null,
  ): Promise<CollectionTagResponse[]> {
    const response = await requestHttp(`${baseUrl}/collections/tags`, {
      headers: buildHeaders(token, viewer),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to fetch tags");
    }

    return response.json();
  }

  async function createTag(
    token: string,
    data: CreateTagInput,
    viewer?: CollectionsViewerContext | null,
  ): Promise<CollectionTagResponse> {
    const response = await requestHttp(`${baseUrl}/collections/tags`, {
      method: "POST",
      headers: buildHeaders(token, viewer),
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to create tag");
    }

    return response.json();
  }

  async function importRequest<T>(
    token: string,
    action: "preview" | "commit",
    input: CollectionImportRequest,
    viewer?: CollectionsViewerContext | null,
  ): Promise<T> {
    const response = await requestHttp(
      `${baseUrl}/collections/import/${action}`,
      {
        method: "POST",
        headers: buildHeaders(token, viewer),
        body: serializeCollectionImportRequest(input),
      },
    );
    const payload = await response.json().catch(() => ({}));
    if (!response.ok && response.status !== 422) {
      throw new Error(
        payload.message || `Failed to ${action} collection import`,
      );
    }
    return payload as T;
  }

  function previewCollectionCsv(
    token: string,
    csv: string,
    options: CollectionImportOptions,
    viewer?: CollectionsViewerContext | null,
  ) {
    return importRequest<CollectionImportPreview>(
      token,
      "preview",
      { csv, options },
      viewer,
    );
  }

  function commitCollectionCsv(
    token: string,
    csv: string,
    options: CollectionImportOptions,
    viewer?: CollectionsViewerContext | null,
  ) {
    return importRequest<CollectionImportResult>(
      token,
      "commit",
      { csv, options },
      viewer,
    );
  }

  function previewCollectionSource(
    token: string,
    input: CollectionImportRequest,
    viewer?: CollectionsViewerContext | null,
  ) {
    return importRequest<CollectionImportPreview>(
      token,
      "preview",
      input,
      viewer,
    );
  }

  function commitCollectionSource(
    token: string,
    input: CollectionImportRequest,
    viewer?: CollectionsViewerContext | null,
  ) {
    return importRequest<CollectionImportResult>(
      token,
      "commit",
      input,
      viewer,
    );
  }

  async function downloadCollectionImportTemplate(
    token: string,
    viewer?: CollectionsViewerContext | null,
  ): Promise<Blob> {
    const response = await requestHttp(
      `${baseUrl}/collections/import/template`,
      { headers: buildHeaders(token, viewer, false) },
    );
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Failed to download import template");
    }
    return response.blob();
  }

  async function downloadCollectionExport(
    token: string,
    format: "csv" | "json" | "manabox" | "moxfield" | "tcgplayer" | "collectr",
    viewer?: CollectionsViewerContext | null,
  ): Promise<Blob> {
    const response = await requestHttp(
      `${baseUrl}/collections/export?format=${format}`,
      { headers: buildHeaders(token, viewer, false) },
    );
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(
        error.message ||
          `Failed to export collection as ${format.toUpperCase()}`,
      );
    }
    return response.blob();
  }

  async function bulkRequest<T>(
    token: string,
    action: "preview" | "commit",
    input: BulkAddRequest,
    viewer?: CollectionsViewerContext | null,
  ): Promise<T> {
    const suffix = action === "preview" ? "/bulk/preview" : "/bulk";
    const response = await requestHttp(`${baseUrl}/collections${suffix}`, {
      method: "POST",
      headers: buildHeaders(token, viewer),
      body: JSON.stringify(input),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok && !(action === "preview" && response.status === 422)) {
      throw new Error(payload.message || `Failed to ${action} Bulk Add`);
    }
    return payload as T;
  }

  function previewBulkAdd(
    token: string,
    input: BulkAddRequest,
    viewer?: CollectionsViewerContext | null,
  ) {
    return bulkRequest<BulkAddPreview>(token, "preview", input, viewer);
  }

  function commitBulkAdd(
    token: string,
    input: BulkAddRequest,
    viewer?: CollectionsViewerContext | null,
  ) {
    return bulkRequest<BulkAddResult>(token, "commit", input, viewer);
  }

  /** Explicit physical-copy removal; the established /cards route remains grouped. */
  async function removeCollectionCopy(
    token: string,
    collectionId: string,
    copyId: string,
  ): Promise<void> {
    const response = await requestHttp(
      `${baseUrl}/collections/${encodeURIComponent(collectionId)}/copies/${encodeURIComponent(copyId)}`,
      {
        method: "DELETE",
        headers: buildHeaders(token, undefined, false),
      },
    );
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message ?? "This copy could not be removed.");
    }
  }
  return {
    getCollections,
    createCollection,
    updateCollection,
    deleteCollection,
    getBinderShareLinks,
    createBinderShareLink,
    revokeBinderShareLink,
    addCardToCollection,
    removeCardFromCollection,
    getCollectionMutationHistory,
    undoCollectionMutation,
    updateCollectionCard,
    getTags,
    createTag,
    previewCollectionCsv,
    commitCollectionCsv,
    previewCollectionSource,
    commitCollectionSource,
    downloadCollectionImportTemplate,
    downloadCollectionExport,
    previewBulkAdd,
    commitBulkAdd,
    removeCollectionCopy,
  };
}
