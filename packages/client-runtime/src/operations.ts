import {
  inventoryIntakeSchema,
  inventorySaleSchema,
  type Card,
  type InventorySaleInput,
  type InventoryIntakeInput,
  type PreviewStorageAuditInput,
  type UpsertBinderPageInput,
  type TrackedPriceItem,
} from "@tcg/api-types";
import type { Api } from "./api";
import type { CardScanResponse } from "./api/scan";
import type { ScanOptions } from "./library";

export interface Intake {
  operationId: string;
  collectionId: string;
  source: "scanner" | "physical-opening";
  rows: Array<{
    rowId: string;
    card: Card;
    quantity: number;
    language?: string;
    certNumber?: string;
    grade?: string;
  }>;
  sealedInventoryId?: string;
  openedQuantity?: number;
}
export type InventoryCommand =
  | { type: "sale"; input: InventorySaleInput }
  | { type: "intake"; input: Intake };
export function intakeBody(input: Intake): InventoryIntakeInput {
  const { collectionId, rows, ...rest } = input;
  if (!collectionId) throw new Error("Choose a binder.");
  return inventoryIntakeSchema.parse({
    ...rest,
    rows: rows.map(({ rowId, card, quantity, language, certNumber, grade }) => {
      const { id, ...data } = card;
      return {
        rowId,
        cardId: id,
        quantity,
        language: language || card.language,
        cardData: { ...data, externalId: id },
        certNumber,
        gradingCompany: certNumber ? "PSA" : undefined,
        gradingScore: grade,
      };
    }),
  });
}
export function moneyCents(value: string) {
  const cleaned = value.trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(cleaned))
    throw new Error("Enter a positive amount with at most two decimal places.");
  const [whole, fraction = ""] = cleaned.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!cents) throw new Error("Enter a positive amount.");
  return cents;
}
export function printingChoices(result: CardScanResponse) {
  const cards = new Map<string, Card>();
  for (const match of [
    ...(result.match ? [result.match] : []),
    ...result.candidates,
  ]) {
    const prints = match.printings?.length
      ? match.printings
      : match.requiresPrintingChoice
        ? []
        : [match];
    for (const print of prints) {
      const card: Card = {
        id: print.externalId,
        name: match.name,
        tcg: match.tcg,
        imageUrl: print.imageUrl ?? undefined,
        setName: print.setName ?? undefined,
        setCode: print.setCode ?? undefined,
        rarity: print.rarity ?? undefined,
      };
      cards.set(card.tcg + ":" + card.id, card);
    }
  }
  return [...cards.values()];
}

// Bind credentials here. Screens only receive operations for the active library.
export function connectedOperations(api: Api, token: string, baseUrl: string) {
  const { collectionOperations: ops, scanSessions: sessions } = api;
  const asset = (path: string) => {
    if (!/^\/uploads\/[a-zA-Z0-9_/-]+\.(jpg|jpeg|png|webp)$/i.test(path))
      throw new Error("Invalid scan photo path.");
    return /^https?:/.test(baseUrl) ? new URL(path, baseUrl).href : path;
  };
  return {
    asset,
    prices: (items: TrackedPriceItem[]) =>
      api.pricing.getTrackedCardPrices(token, items),
    inventory: async (command: InventoryCommand) => {
      if (command.type === "sale")
        return api.pricing.recordInventorySale(
          token,
          inventorySaleSchema.parse(command.input),
        );
      return api.inventoryIntake.commitInventoryIntake(
        token,
        command.input.collectionId,
        intakeBody(command.input),
      );
    },
    rapid: (input: Parameters<typeof ops.createRapidEntry>[1]) =>
      ops.createRapidEntry(token, input),
    cost: (input: Parameters<typeof ops.splitAcquisitionCost>[1]) =>
      ops.splitAcquisitionCost(token, input),
    psa: (number: string) => ops.lookupPsaCertificate(token, number),
    containers: () => ops.getStorageContainers(token),
    audit: (input: PreviewStorageAuditInput, save = false) =>
      save
        ? ops.commitStorageAudit(token, input)
        : ops.previewStorageAudit(token, input),
    sealed: () => api.sealed.getSealedInventory(token),
    scan: (
      file: File,
      tcg?: string,
      options?: ScanOptions & {
        signal?: AbortSignal;
        onRateLimit?: (seconds: number) => void;
      },
      saveDebugCapture = false,
    ) =>
      api.scan.scanCardImageApi({
        token,
        file,
        tcg,
        ...options,
        saveDebugCapture,
        captureSource: saveDebugCapture ? "react-native" : undefined,
      }),
    outlines: (image: File, signal: AbortSignal) =>
      api.cardGeometry.detect({ token, image, signal }),
    pages: (id: string) => api.binderPages.getBinderPages(token, id),
    page: (id: string, input: UpsertBinderPageInput, photo?: File) =>
      api.binderPages.saveBinderPage(token, id, input, photo),
    captures: () =>
      api.scan.getCardScanDebugCapturesApi({ token, scope: "mine", limit: 50 }),
    label: (
      input: Omit<
        Parameters<typeof api.scan.updateCardScanDebugCaptureApi>[0],
        "token"
      >,
    ) => api.scan.updateCardScanDebugCaptureApi({ ...input, token }),
    share: (input: Parameters<typeof sessions.addSharedScanItem>[1]) =>
      sessions.addSharedScanItem(token, input),
    createSession: (language: string) =>
      sessions.createSharedScanSession(token, language),
    received: (id: string) => sessions.getSharedScanItems(token, id),
  };
}
export type Connected = ReturnType<typeof connectedOperations>;
export type ServerOperation<A> = (
  ops: Connected,
  signal: AbortSignal,
) => Promise<A>;

export interface ScanChoice {
  reviewRequired?: boolean;
  clearFrame?: boolean;
  cards: Card[];
  confidence: number;
  diagnostics: unknown;
}
export type Corner = { x: number; y: number };
export type Quad = [Corner, Corner, Corner, Corner];
export type Photo = { uri: string; file: File; width: number; height: number };
export type GameDownload = {
  id: string;
  name: string;
  version: string;
  update?: string;
  capabilities: string[];
  error?: string;
};
export interface NativeActions {
  market: import("@tcg/api-types").TrackedPriceResult[];
  packages: GameDownload[];
  install: GameDownload[];
  update: GameDownload[];
  capability: GameDownload[];
  offlineSearch: Card[];
  recognize: ScanChoice & { backSample?: number[] };
  scanFooter: string;
  scannerSettings: Record<string, boolean>;
  diagnostics: Record<string, unknown>;
  intake: import("@tcg/api-types").InventoryIntakeReceipt;
  sale: import("@tcg/api-types").InventorySaleReceipt;
  saveSimulation: boolean;
  favorite: boolean;
  crop: string;
  savePage: import("@tcg/api-types").BinderPage;
  pages: import("@tcg/api-types").BinderPage[];
}
