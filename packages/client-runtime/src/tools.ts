import type {
  ServerFeatures,
  StorageContainer,
  StorageContainerKind,
} from "@tcg/api-types";
import type { Api } from "./api";

export const tools = {
  history: "Collection history",
  sets: "Sets",
  decks: "Decks",
  guides: "Guides",
  sealed: "Sealed inventory",
  storage: "Storage",
  analytics: "Analytics",
  alerts: "Price alerts",
  trades: "Trades",
  finance: "Transactions",
  notifications: "Activity",
  onlineCodes: "Code vault",
} as const;
export type Tool = keyof typeof tools;
export const restrictions: Partial<Record<Tool, keyof ServerFeatures>> = {
  decks: "decks",
  sealed: "sealed",
  analytics: "analytics",
  alerts: "alerts",
  trades: "trades",
  finance: "finance",
  notifications: "notifications",
  onlineCodes: "onlineCodes",
};
export interface ToolRow {
  id: string;
  title: string;
  detail: string;
  image?: string;
  set?: { game: string; code: string };
  follow?: string;
  lines?: string[];
  canUndo?: boolean;
  storage?: StorageContainer;
}

export async function browse(
  api: Api,
  token: string,
  tool: Tool,
): Promise<ToolRow[]> {
  switch (tool) {
    case "history":
      return (
        await api.collections.getCollectionMutationHistory(token)
      ).entries.map((entry) => ({
        id: entry.id,
        title: entry.summary,
        detail: [
          entry.createdAt.slice(0, 10),
          entry.operationKind,
          entry.affectedCopies +
            (entry.affectedCopies === 1 ? " copy" : " copies"),
        ].join(" · "),
        canUndo: entry.canUndo === true,
      }));
    case "sets":
      return (await api.cards.getSets(token)).map((set) => ({
        id: set.tcg + ":" + set.code,
        title: set.name,
        detail: [set.tcg, set.code, set.releaseDate]
          .filter(Boolean)
          .join(" · "),
        image: set.iconUrl,
        set: { game: set.tcg, code: set.code },
      }));
    case "decks":
      return (await api.decks.getDecks(token)).map((deck) => ({
        id: deck.id,
        title: deck.name,
        detail: deck.tcg + " · " + deck.cardCount + " cards",
        lines: deck.cards.map(
          (card) => card.quantity + " × " + card.name + " · " + card.zone,
        ),
      }));
    case "guides":
      return (await api.guides.getCollectionGuides(token)).map((guide) => ({
        id: guide.id,
        title: guide.title,
        detail: guide.description,
        image: guide.coverImageUrl,
        follow: guide.followed ? undefined : guide.slug,
      }));
    case "sealed":
      return (await api.sealed.getSealedInventory(token)).map((item) => ({
        id: item.id,
        title: item.product.name,
        detail: item.quantity + " owned · " + item.product.tcg,
        image: item.product.imageUrl,
      }));
    case "storage":
      return (await api.collectionOperations.getStorageContainers(token)).map(
        (container) => ({
          id: container.id,
          title: container.name,
          detail: container.kind,
          storage: container,
        }),
      );
    case "analytics":
      return (
        await api.analytics.getCollectionValueBreakdown(token)
      ).byBinder.map((row) => ({
        id: row.binderId,
        title: row.binderName,
        detail:
          row.cardCount +
          " cards · " +
          row.value.toFixed(2) +
          " estimated value",
      }));
    case "alerts":
      return (await api.pricing.getAlerts(token)).map((alert) => ({
        id: alert.id,
        title: alert.cardName,
        detail: [
          alert.direction,
          alert.targetPrice,
          alert.currency,
          alert.isActive ? alert.state : "paused",
        ].join(" "),
        image: alert.imageUrl,
      }));
    case "trades":
      return (await api.trading.getTrades(token)).map((trade) => ({
        id: trade.id,
        title: trade.message || "Trade · " + trade.status,
        detail:
          trade.cards.length +
          " cards · " +
          trade.status +
          " · " +
          trade.settlementStatus,
      }));
    case "finance":
      return (await api.pricing.getTransactions(token)).map((tx) => ({
        id: tx.id,
        title: tx.cardName || tx.type,
        detail: [tx.type, tx.amount, tx.currency, tx.date.slice(0, 10)].join(
          " · ",
        ),
      }));
    case "notifications":
      return (await api.notifications.getNotifications(token)).map((n) => ({
        id: n.id,
        title: (n.read ? "" : "● ") + n.title,
        detail: n.body,
      }));
    case "onlineCodes":
      return (await api.onlineCodes.getOnlineCodes(token)).map((code) => ({
        id: code.id,
        title: code.productName || code.tcg,
        detail: code.status,
        lines: [code.code],
      }));
  }
}

export type ToolAction =
  | { type: "undo"; id: string }
  | { type: "container"; name: string; kind: StorageContainerKind }
  | { type: "renameContainer"; id: string; name: string }
  | {
      type: "compartment";
      containerId: string;
      label: string;
      order: number;
      rows: number;
      columns: number;
    }
  | { type: "renameCompartment"; id: string; label: string }
  | {
      type: "place";
      compartmentId: string;
      slotIndex: number;
      collectionEntryId: string;
    }
  | { type: "unplace"; id: string };

export async function performToolAction(
  api: Api,
  token: string,
  action: ToolAction,
) {
  const storage = api.collectionOperations;
  switch (action.type) {
    case "undo":
      // Retrying a lost response must identify the same logical undo.
      await api.collections.undoCollectionMutation(
        token,
        action.id,
        "undo-audit-" + action.id,
      );
      break;
    case "container":
      await storage.createStorageContainer(token, {
        name: action.name,
        kind: action.kind,
      });
      break;
    case "renameContainer":
      await storage.updateStorageContainer(token, action.id, {
        name: action.name,
      });
      break;
    case "compartment": {
      const { containerId, label, order, rows, columns } = action;
      await storage.createStorageCompartment(token, {
        containerId,
        label,
        order,
        rows,
        columns,
        capacity: rows * columns,
      });
      break;
    }
    case "renameCompartment":
      await storage.updateStorageCompartment(token, action.id, {
        label: action.label,
      });
      break;
    case "place":
      await storage.placeStorageCopy(token, {
        compartmentId: action.compartmentId,
        collectionEntryId: action.collectionEntryId,
        slotIndex: action.slotIndex,
        quantity: 1,
      });
      break;
    case "unplace":
      await storage.removeStoragePlacement(token, action.id);
      break;
  }
}
