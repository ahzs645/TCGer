import { applyInventory } from "./inventory";
import {
  mergePortableBackups,
  normalizePortableBackup,
  type Card,
  type PortableBackup,
  type PortableCopy,
} from "@tcg/api-types";
import { DEMO_CARDS } from "./demo-cards";
import {
  attempt,
  type Change,
  type LibraryService,
  type Snapshot,
} from "./library";

// The storage adapter commits an entire validated document or leaves the prior
// one intact. SQLite provides the transaction on device. Demo is memory only.
export interface Documents {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
  newId(): string;
}

type Printing = PortableCopy["card"];
function key(card: Pick<Card, "tcg" | "id">) {
  return JSON.stringify([card.tcg, card.id]);
}
function baseKey(card: Printing) {
  return key({
    tcg: card.tcg,
    id: typeof card.baseExternalId === "string" ? card.baseExternalId : card.id,
  });
}
function catalogCard(card: Printing): Card {
  return {
    id: card.id,
    name: card.name,
    tcg: card.tcg,
    setCode: card.setCode ?? undefined,
    setName: card.setName ?? undefined,
    collectorNumber: card.collectorNumber ?? undefined,
    imageUrl: card.imageUrl ?? undefined,
    rarity: card.rarity ?? undefined,
    printingKey:
      typeof card.printingKey === "string" ? card.printingKey : undefined,
    baseExternalId:
      typeof card.baseExternalId === "string" ? card.baseExternalId : undefined,
    language: typeof card.language === "string" ? card.language : undefined,
  };
}

function project(data: PortableBackup): Snapshot {
  const owned = new Map<string, number>();
  const byBase = new Map<string, number>();
  const prefs = data.sections.preferences;
  const preferences = {
    showPricing: !(
      prefs &&
      typeof prefs === "object" &&
      "showPricing" in prefs &&
      prefs.showPricing === false
    ),
    showCardNumbers: !(
      prefs &&
      typeof prefs === "object" &&
      "showCardNumbers" in prefs &&
      prefs.showCardNumbers === false
    ),
  };
  const binders = data.binders.map((b) => ({
    id: b.id!,
    name: b.name,
    colorHex: b.colorHex,
    cards: b.cards.map((copy) => {
      const k = key(copy.card);
      owned.set(k, (owned.get(k) ?? 0) + copy.quantity);
      const base = baseKey(copy.card);
      byBase.set(base, (byBase.get(base) ?? 0) + copy.quantity);
      return {
        id: copy.id!,
        card: catalogCard(copy.card),
        copies:
          copy.quantity === 1
            ? [
                {
                  id: copy.id!,
                  condition: copy.condition ?? undefined,
                  language: copy.details.language ?? undefined,
                  notes: copy.details.notes ?? undefined,
                  tags: Array.isArray(copy.details.tags)
                    ? copy.details.tags
                    : [],
                },
              ]
            : [],
        quantity: copy.quantity,
        price: copy.price ?? undefined,
        notes: copy.details.notes ?? undefined,
      };
    }),
  }));
  const wishlists = data.wishlists.map((w) => ({
    id: w.id!,
    name: w.name,
    colorHex: w.colorHex,
    cards: w.cards.map((entry) => ({
      id: entry.id!,
      card: catalogCard(entry.card),
      quantity: entry.desiredQuantity,
      owned:
        (w.matchAnyPrinting
          ? byBase.get(baseKey(entry.card))
          : owned.get(key(entry.card))) ?? 0,
      notes: entry.notes ?? undefined,
    })),
  }));
  return { binders, wishlists, preferences };
}

// Some version 2 exports omit wishlist item IDs. Assign them before merging
// so re-import cannot collapse multiple rows into the same undefined key.
function decode(input: unknown) {
  const data = normalizePortableBackup(input);
  for (const list of data.wishlists) {
    for (const [index, row] of list.cards.entries())
      row.id ??= JSON.stringify([list.id, key(row.card), index]);
  }
  return data;
}

function edit(data: PortableBackup, change: Change, newId: () => string) {
  switch (change.type) {
    case "create": {
      const base = {
        id: newId(),
        name: change.name,
        colorHex: change.colorHex,
        cards: [],
      };
      if (change.kind === "binders") data.binders.push(base);
      else data.wishlists.push({ ...base, matchAnyPrinting: false, rules: [] });
      break;
    }
    case "rename": {
      const list = data[change.kind].find((l) => l.id === change.id);
      if (!list) throw new Error("List no longer exists.");
      list.name = change.name;
      break;
    }
    case "preferences": {
      const current = data.sections.preferences;
      data.sections.preferences = {
        ...(current && typeof current === "object" ? current : {}),
        ...change.values,
      };
      break;
    }
    case "editCopy":
    case "removeCopy": {
      const list = data.binders.find((l) => l.id === change.id);
      const row = list?.cards.find((r) => r.id === change.copyId);
      if (!list || !row || row.quantity !== 1)
        throw new Error("Select a single, existing copy.");
      if (change.type === "removeCopy") {
        list.cards = list.cards.filter((r) => r !== row);
        break;
      }
      row.details.notes = change.notes || undefined;
      row.details.language = change.language || undefined;
      row.condition = change.condition || undefined;
      if (change.targetId !== change.id) {
        const destination = data.binders.find((b) => b.id === change.targetId);
        if (!destination) throw new Error("Destination no longer exists.");
        list.cards = list.cards.filter((r) => r !== row);
        destination.cards.push(row);
      }
      break;
    }
    case "removeWish": {
      const list = data.wishlists.find((l) => l.id === change.id);
      if (!list) throw new Error("Wishlist no longer exists.");
      list.cards = list.cards.filter((c) => c.id !== change.itemId);
      break;
    }
    case "add": {
      const { card, quantity, notes } = change;
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99)
        throw new Error("Choose 1 to 99 copies.");
      if (change.kind === "binders") {
        const list = data.binders.find((l) => l.id === change.id);
        if (!list) throw new Error("Binder no longer exists.");
        for (let i = 0; i < quantity; i++)
          list.cards.push({
            id: newId(),
            card,
            quantity: 1,
            details: { notes },
            condition: list.defaultCondition,
          });
      } else {
        const list = data.wishlists.find((l) => l.id === change.id);
        if (!list) throw new Error("Wishlist no longer exists.");
        const row = list.cards.find((r) => key(r.card) === key(card));
        if (row) {
          if (row.desiredQuantity + quantity > 99)
            throw new Error(
              "A wishlist can request up to 99 copies of each card.",
            );
          row.desiredQuantity += quantity;
          if (notes) row.notes = notes;
        } else
          list.cards.push({
            id: newId(),
            card,
            desiredQuantity: quantity,
            notes,
          });
      }
    }
  }
}

export function localLibrary(store: Documents, demo = false): LibraryService {
  let pending = Promise.resolve();
  async function read() {
    const raw = await store.read();
    if (raw !== null) return decode(JSON.parse(raw));
    return decode({
      formatVersion: 2,
      exportedAt: new Date().toISOString(),
      binders: demo
        ? [
            {
              id: "samples",
              name: "First editions",
              cards: DEMO_CARDS.filter((_, i) => i % 5 === 0).map((card) => ({
                card,
                quantity: 1,
                price: card.price,
              })),
            },
          ]
        : [],
      wishlists: demo
        ? [
            {
              id: "wanted",
              name: "On the lookout",
              cards: [{ card: DEMO_CARDS[1] }],
            },
          ]
        : [],
    });
  }
  function transaction(change: (data: PortableBackup) => PortableBackup) {
    return attempt((signal) => {
      const work = pending.then(async () => {
        const updated = decode(change(await read()));
        updated.exportedAt = new Date().toISOString();
        if (signal.aborted) throw new Error("Cancelled.");
        await store.write(JSON.stringify(updated));
      });
      pending = work.catch(() => {});
      return work;
    });
  }
  return {
    load: attempt(async () => {
      await pending;
      return project(await read());
    }),
    change: (change) =>
      transaction((data) => {
        edit(data, change, store.newId);
        return data;
      }),
    localCommit: (command) =>
      attempt((signal) => {
        const work = pending.then(async () => {
          const data = await read();
          const receipt = applyInventory(data, command, store.newId);
          const updated = decode(data);
          updated.exportedAt = new Date().toISOString();
          if (signal.aborted) throw new Error("Cancelled.");
          await store.write(JSON.stringify(updated));
          return receipt;
        });
        pending = work.then(
          () => {},
          () => {},
        );
        return work;
      }),
    search: querySearch,
    backup: demo
      ? undefined
      : {
          export: attempt(async () => {
            await pending;
            return read();
          }),
          merge: (input) =>
            transaction((before) =>
              mergePortableBackups(before, decode(input)),
            ),
        },
  };
  function querySearch(query: string, game?: string) {
    return attempt(async () => {
      await pending;
      const data = await read();
      const cards = new Map<string, Card>();
      if (demo) for (const card of DEMO_CARDS) cards.set(key(card), card);
      for (const list of [...data.binders, ...data.wishlists]) {
        for (const { card } of list.cards)
          cards.set(key(card), catalogCard(card));
      }
      return [...cards.values()].filter(
        (card) =>
          (!game || card.tcg === game) &&
          [card.name, card.setName, card.setCode, card.collectorNumber, card.id]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase()),
      );
    });
  }
}

export function demoLibrary() {
  let raw: string | null = null;
  let counter = 0;
  return localLibrary(
    {
      read: async () => raw,
      write: async (value) => {
        raw = value;
      },
      newId: () => "demo-" + ++counter,
    },
    true,
  );
}
