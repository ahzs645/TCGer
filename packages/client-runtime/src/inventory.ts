import {
  inventorySaleSchema,
  type InventoryIntakeReceipt,
  type InventorySaleReceipt,
  type PortableBackup,
} from "@tcg/api-types";
import { intakeBody, type InventoryCommand } from "./operations";

export type Receipt = InventoryIntakeReceipt | InventorySaleReceipt;

// The SQLite adapter serializes this edit and the receipt in a single write.
export function applyInventory(
  data: PortableBackup,
  command: InventoryCommand,
  newId: () => string,
): Receipt {
  const { operationId, collectionId } = command.input;
  const log = (data.sections.workspaceReceipts ?? {}) as Record<
    string,
    { command: InventoryCommand; receipt: Receipt }
  >;
  const existing = log[operationId];
  if (existing) {
    if (JSON.stringify(existing.command) !== JSON.stringify(command))
      throw new Error("This receipt belongs to a different request.");
    return existing.receipt;
  }
  const list = data.binders.find((b) => b.id === collectionId);
  if (!list) throw new Error("Binder no longer available.");
  let receipt: Receipt;
  if (command.type === "sale") {
    const input = inventorySaleSchema.parse(command.input);
    const ids = new Set(input.copyIds);
    if (
      input.copyIds.some(
        (id) => !list.cards.some((row) => row.id === id && row.quantity === 1),
      )
    )
      throw new Error("One of the selected copies has changed.");
    if (input.removeFromInventory)
      list.cards = list.cards.filter((c) => !ids.has(c.id!));
    receipt = {
      operationId,
      transactionId: newId(),
      copyIds: input.copyIds,
      removedCopyIds: input.removeFromInventory ? input.copyIds : [],
      amount: input.amount,
      currency: input.currency,
    };
  } else {
    const body = intakeBody(command.input);
    if (body.sealedInventoryId)
      throw new Error("Sealed openings require a connected server.");
    const rows = command.input.rows.map((row) => {
      const entryIds = Array.from({ length: row.quantity }, () => {
        const id = newId();
        list.cards.push({
          id,
          quantity: 1,
          card: row.card,
          details: {
            language: row.language ?? row.card.language,
            certNumber: row.certNumber,
            gradingCompany: row.certNumber ? "PSA" : undefined,
            gradingScore: row.grade,
          },
          condition: list.defaultCondition,
        });
        return id;
      });
      return { rowId: row.rowId, entryIds };
    });
    receipt = { operationId, entryIds: rows.flatMap((r) => r.entryIds), rows };
  }
  data.sections.workspaceReceipts = {
    ...log,
    [operationId]: { command, receipt },
  };
  return receipt;
}

export interface FileStore {
  read: (key: string) => Promise<string | null>;
  write: (key: string, value: string) => Promise<void>;
}
export function scopedStore(store: FileStore, scope: string) {
  const prefix = JSON.stringify(["tcger.tools.v1", scope]);
  let queue = Promise.resolve();
  return {
    async get<T>(name: string, fallback: T): Promise<T> {
      await queue;
      const value = await store.read(prefix + name);
      return value == null ? fallback : JSON.parse(value);
    },
    put(name: string, value: unknown) {
      const json = JSON.stringify(value);
      const write = queue.then(() => store.write(prefix + name, json));
      queue = write.catch(() => {});
      return write;
    },
  };
}
export type ScopedStore = ReturnType<typeof scopedStore>;
export async function submitOnce(
  store: ScopedStore,
  command: InventoryCommand,
  send: (command: InventoryCommand) => Promise<Receipt>,
) {
  const pending = await store.get<InventoryCommand | null>("pending", null);
  if (pending && JSON.stringify(command) !== JSON.stringify(pending))
    throw new Error(
      "Reconcile the pending receipt before starting another transaction.",
    );
  await store.put("pending", command);
  const receipt = await send(command);
  if (receipt.operationId !== command.input.operationId)
    throw new Error(
      "Unexpected operation ID. Check inventory before retrying.",
    );
  await store.put("receipt", receipt);
  await store.put("pending", null);
  return receipt;
}
