"use client";
import { useState } from "react";
import { Text, View } from "react-native";
import {
  inventorySaleSchema,
  previewStorageAuditSchema,
  type Card,
  type PreviewStorageAuditInput,
  type PsaCertLookupResponse,
  type StorageAuditPreview,
} from "@tcg/api-types";
import { submitOnce, type Receipt } from "@tcg/client-runtime/inventory";
import {
  intakeBody,
  moneyCents,
  type Intake,
  type InventoryCommand,
} from "@tcg/client-runtime/operations";
import { Button, Field, Row, games, styles as s } from "./ui";
import {
  Binder,
  Choice,
  Confirm,
  Load,
  Toggle,
  useSaved,
  type Context,
} from "./toolkit";

function Commit({
  ctx,
  command,
  done,
  title,
  disabled,
}: {
  ctx: Context;
  command: () => InventoryCommand;
  done: (saved: InventoryCommand) => void;
  title: string;
  disabled: boolean;
}) {
  const [pending, set, ready] = useSaved<InventoryCommand | null>(
    ctx,
    "pending",
    null,
  );
  const [receipt, show] = useSaved<Receipt | null>(ctx, "receipt", null);
  if (ctx.demo)
    return (
      <Text style={s.meta}>Open your library to record physical copies.</Text>
    );
  function save() {
    let saved: InventoryCommand;
    ctx.perform(
      async () => {
        const request = pending ?? command();
        if (request.type === "intake") intakeBody(request.input);
        else inventorySaleSchema.parse(request.input);
        try {
          const result = await submitOnce(ctx.files, request, async (op) => {
            if (ctx.remote)
              return ctx.remote.execute((api) => api.inventory(op));
            if (ctx.client.apple)
              return ctx.client.apple.invoke(op.type, op.input);
            return ctx.client.localCommit!(op);
          });
          saved = request;
          show(result);
          set(null);
          ctx.updated();
        } catch (e) {
          set(await ctx.files.get("pending", null));
          throw e;
        }
      },
      () => done(saved),
    );
  }
  return (
    <View style={s.stack}>
      {pending ? (
        <>
          <Text style={s.label}>
            Unconfirmed {pending.type} · {pending.input.operationId}
          </Text>
          <Text style={s.meta}>
            Check your inventory. Retrying sends the exact original request.
          </Text>
          <Text selectable style={s.meta}>
            {JSON.stringify(pending.input, null, 2)}
          </Text>
          <Confirm
            title="Retry pending receipt"
            disabled={ctx.busy}
            action={save}
          />
          <Confirm
            title="Forget reconciled request"
            disabled={ctx.busy}
            action={() => set(null)}
          />
        </>
      ) : (
        <Confirm
          title={title}
          action={save}
          disabled={ctx.busy || !ready || disabled}
        />
      )}
      {receipt && (
        <>
          <Text style={s.label}>Latest receipt</Text>
          <Text selectable style={s.meta}>
            {JSON.stringify(receipt, null, 2)}
          </Text>
        </>
      )}
    </View>
  );
}

export function InventoryReview({
  ctx,
  rows,
  source,
  done,
}: {
  ctx: Context;
  rows: Intake["rows"];
  source: Intake["source"];
  done?: (confirmed: Set<string>) => void;
}) {
  const [collectionId, choose] = useState(ctx.data.binders[0]?.id ?? "");
  const [link, toggle] = useState(false),
    [stock, select] = useState(""),
    [units, count] = useState("1");
  const [max, limit] = useState(0);
  if (ctx.demo) return null;
  return (
    <View style={s.panel}>
      <Text style={s.heading}>Review physical cards</Text>
      {rows.map((row) => (
        <Text key={row.rowId} style={s.text}>
          {row.quantity} × {row.card.name} · {row.card.setCode}{" "}
          {row.card.collectorNumber} {row.language}{" "}
          {row.certNumber && "PSA " + row.certNumber + " · " + row.grade}
        </Text>
      ))}
      <Binder data={ctx.data} value={collectionId} set={choose} />
      {source === "physical-opening" && ctx.remote && (
        <>
          <Toggle
            label="Decrement sealed inventory"
            value={link}
            set={toggle}
          />
          {link && (
            <Load
              id="stock"
              load={(signal) =>
                ctx.remote!.execute((api) => api.sealed(), signal)
              }
            >
              {(items) => (
                <>
                  <Choice
                    values={Object.fromEntries(
                      items
                        .filter((i) => i.quantity > 0)
                        .map((i) => [
                          i.id,
                          i.product.name + " × " + i.quantity,
                        ]),
                    )}
                    value={stock}
                    set={(id) => {
                      select(id);
                      limit(items.find((i) => i.id === id)!.quantity);
                    }}
                  />
                  <Field
                    label="Units opened"
                    keyboardType="number-pad"
                    value={units}
                    onChangeText={count}
                  />
                </>
              )}
            </Load>
          )}
        </>
      )}
      <Commit
        ctx={ctx}
        title="Save reviewed cards"
        disabled={
          !rows.length ||
          !collectionId ||
          (link &&
            (!stock || !/^\d+$/.test(units) || +units < 1 || +units > max))
        }
        command={() => ({
          type: "intake",
          input: {
            operationId: ctx.io.id(),
            collectionId,
            source,
            rows,
            ...(link
              ? { sealedInventoryId: stock, openedQuantity: +units }
              : {}),
          },
        })}
        done={(saved) => {
          // The shared pending operation might belong to a different panel.
          if (saved.type !== "intake" || saved.input.source !== source) return;
          const confirmed = new Set(saved.input.rows.map((row) => row.rowId));
          if (!rows.some((row) => confirmed.has(row.rowId))) return;
          toggle(false);
          select("");
          done?.(confirmed);
        }}
      />
    </View>
  );
}

export function IntakePanel({ ctx }: { ctx: Context }) {
  const remote = ctx.remote!;
  const [mode, switchMode] = useState("rapid"),
    [game, select] = useState("pokemon"),
    [code, scope] = useState(""),
    [number, set] = useState(""),
    [quantity, count] = useState("1");
  const [binder, choose] = useState(ctx.data.binders[0]?.id ?? "");
  const [cert, lookup] = useState(""),
    [psa, found] = useState<PsaCertLookupResponse>(),
    [cards, list] = useState<Card[]>([]),
    [card, pick] = useState<Card>();
  const [rows, stage] = useState<Intake["rows"]>([]),
    [receipt, show] = useState("");
  const reset = () => {
    list([]);
    pick(undefined);
  };
  const clear = () => {
    reset();
    stage([]);
    found(undefined);
    set("");
  };
  return (
    <>
      <Choice
        values={{ rapid: "Rapid entry", psa: "PSA certificate" }}
        value={mode}
        set={(id) => {
          clear();
          switchMode(id);
        }}
      />
      <Choice
        values={games}
        value={game}
        set={(id) => {
          clear();
          select(id);
        }}
      />
      {mode === "psa" ? (
        <>
          <Field
            label="PSA certificate number"
            value={cert}
            onChangeText={(v) => {
              clear();
              lookup(v);
            }}
          />
          <Button
            title="Look up certificate"
            disabled={ctx.busy || !cert.trim()}
            onPress={() =>
              ctx.perform(async () => {
                const result = await remote.execute((api) =>
                  api.psa(cert.trim()),
                );
                found(result);
                set(result.searchableName ?? result.subject ?? "");
              }, reset)
            }
          />
          {psa && (
            <Text style={s.text}>
              {[
                psa.brand,
                psa.year,
                psa.subject,
                psa.cardNumber,
                psa.variety,
                psa.gradeLabel ?? psa.grade,
                "Population " + (psa.population ?? "unknown"),
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          )}
        </>
      ) : (
        <Field
          label="Set code"
          value={code}
          onChangeText={(v) => {
            clear();
            scope(v);
          }}
        />
      )}
      <Field
        label={mode === "rapid" ? "Collector number" : "Confirm card name"}
        value={number}
        onChangeText={(v) => {
          reset();
          set(v);
        }}
      />
      <Button
        title="Find printings"
        disabled={
          ctx.busy || !number.trim() || (mode === "rapid" ? !code.trim() : !psa)
        }
        onPress={() =>
          ctx.perform(
            async () => {
              reset();
              const results =
                mode === "rapid"
                  ? (await remote.set(game, code.trim())).filter(
                      (c) =>
                        c.collectorNumber?.toLowerCase() ===
                        number.trim().toLowerCase(),
                    )
                  : await ctx.client.search(number.trim(), game);
              if (!results.length) throw new Error("No matching printings.");
              list(results);
            },
            () => {},
          )
        }
      />
      {cards.map((c) => (
        <Row
          key={c.id}
          title={(card === c ? "✓ " : "") + c.name}
          detail={[
            c.setName,
            c.setCode,
            c.collectorNumber,
            c.rarity,
            c.language,
          ]
            .filter(Boolean)
            .join(" · ")}
          image={c.imageUrlSmall}
          onPress={() => pick(c)}
        />
      ))}
      {mode === "psa" ? (
        psa &&
        card && (
          <InventoryReview
            ctx={ctx}
            source="scanner"
            rows={[
              {
                card,
                quantity: 1,
                rowId: psa.certNumber,
                certNumber: psa.certNumber,
                grade: psa.grade?.toString() ?? psa.gradeLabel,
              },
            ]}
            done={() => {
              clear();
              lookup("");
            }}
          />
        )
      ) : (
        <>
          <Field
            label="Copies"
            value={quantity}
            onChangeText={count}
            keyboardType="number-pad"
          />
          <Button
            title="Stage printing"
            disabled={
              !card ||
              !/^\d+$/.test(quantity) ||
              +quantity < 1 ||
              +quantity > 100
            }
            onPress={() => {
              stage([
                ...rows,
                { rowId: ctx.io.id(), card: card!, quantity: +quantity },
              ]);
              set("");
              reset();
            }}
          />
          {rows.map((r) => (
            <Row
              key={r.rowId}
              title={
                r.quantity + " × " + r.card.name + " #" + r.card.collectorNumber
              }
              detail="Remove from draft"
              onPress={() => stage(rows.filter((row) => row !== r))}
            />
          ))}
          <Binder data={ctx.data} value={binder} set={choose} />
          <Confirm
            title="Record rapid entry"
            disabled={ctx.busy || !binder || !rows.length}
            action={() =>
              ctx.perform(async () => {
                const result = await remote.execute((api) =>
                  api.rapid({
                    binderId: binder,
                    tcg: game,
                    setCode: code.trim(),
                    entries: rows.map((r) => ({
                      rowId: r.rowId,
                      collectorNumber: r.card.collectorNumber!,
                      card: { ...r.card, externalId: r.card.id },
                      quantity: r.quantity,
                    })),
                  }),
                );
                show(
                  result.addedCopies + " copies · receipt " + result.receiptId,
                );
                ctx.updated();
              }, clear)
            }
          />
          <Text selectable style={s.meta}>
            {receipt}
          </Text>
        </>
      )}
    </>
  );
}

export function FinancePanel({ ctx }: { ctx: Context }) {
  const [binder, choose] = useState(ctx.data.binders[0]?.id ?? ""),
    [selected, set] = useState<Record<string, string>>({});
  const [amount, change] = useState(""),
    [currency, unit] = useState("USD"),
    [mode, select] = useState("sale"),
    [remove, toggle] = useState(false),
    [fees, fee] = useState(""),
    [shipping, ship] = useState("");
  const [receipt, show] = useState(""),
    [query, search] = useState("");
  const [used, exclude] = useState<string[]>([]);
  const copies =
    ctx.data.binders
      .find((b) => b.id === binder)
      ?.cards.flatMap((i) =>
        (i.copies ?? [])
          .filter((c) => !used.includes(c.id))
          .map((c) => ({ ...c, card: i.card })),
      ) ?? [];
  const ids = Object.keys(selected);
  const disabled =
    !ids.length || !amount || !/^([A-Z]{3})$/.test(currency) || ctx.busy;
  const reset = () => {
    set({});
    change("");
    fee("");
    ship("");
  };
  const [operation, renew] = useState(ctx.io.id);
  return (
    <>
      {ctx.remote && (
        <Choice
          values={{
            sale: "Sale",
            equal: "Split equally",
            weighted: "Split by weight",
          }}
          value={mode}
          set={select}
        />
      )}
      <Binder
        data={ctx.data}
        value={binder}
        set={(id) => {
          set({});
          choose(id);
        }}
      />
      <Field label="Find a physical copy" value={query} onChangeText={search} />
      {copies
        .filter(
          (c) =>
            selected[c.id] !== undefined ||
            [c.card.name, c.id, c.card.setCode]
              .join(" ")
              .toLowerCase()
              .includes(query.toLowerCase()),
        )
        .map((c) => (
          <View key={c.id}>
            <Toggle
              label={[
                c.card.name,
                c.card.setCode,
                c.condition,
                c.language,
                c.id,
              ]
                .filter(Boolean)
                .join(" · ")}
              value={selected[c.id] !== undefined}
              set={(on) => {
                const next = { ...selected };
                if (on) next[c.id] = "1";
                else delete next[c.id];
                set(next);
              }}
            />
            {mode === "weighted" && selected[c.id] !== undefined && (
              <Field
                label="Weight"
                keyboardType="decimal-pad"
                value={selected[c.id]}
                onChangeText={(v) => set({ ...selected, [c.id]: v })}
              />
            )}
          </View>
        ))}
      <Text style={s.meta}>
        {ids.length} of {copies.length} individual copies selected
      </Text>
      <Field
        label={mode === "sale" ? "Gross sale amount" : "Total cost"}
        keyboardType="decimal-pad"
        value={amount}
        onChangeText={change}
      />
      <Field
        label="Currency"
        maxLength={3}
        value={currency}
        onChangeText={(v) => unit(v.toUpperCase())}
      />
      {mode === "sale" ? (
        <>
          <Field
            label="Fees"
            value={fees}
            onChangeText={fee}
            keyboardType="decimal-pad"
          />
          <Field
            label="Shipping cost"
            value={shipping}
            onChangeText={ship}
            keyboardType="decimal-pad"
          />
          <Toggle
            label="Remove sold copies from inventory"
            value={remove}
            set={toggle}
          />
          <Commit
            ctx={ctx}
            disabled={disabled}
            title="Record sale"
            command={() => ({
              type: "sale",
              input: {
                operationId: ctx.io.id(),
                collectionId: binder,
                copyIds: ids,
                currency,
                amount: moneyCents(amount) / 100,
                removeFromInventory: remove,
                fees: fees ? moneyCents(fees) / 100 : undefined,
                shippingCost: shipping ? moneyCents(shipping) / 100 : undefined,
              },
            })}
            done={(saved) => {
              if (saved.type !== "sale") return;
              if (saved.input.removeFromInventory)
                exclude([...used, ...saved.input.copyIds]);
              reset();
            }}
          />
        </>
      ) : (
        <>
          <Confirm
            title="Allocate cost"
            disabled={disabled}
            action={() =>
              ctx.perform(
                async () => {
                  const lines = ids.map((collectionEntryId) => ({
                    collectionEntryId,
                    weight:
                      mode === "weighted"
                        ? Number(selected[collectionEntryId])
                        : undefined,
                  }));
                  if (
                    lines.some(
                      (l) =>
                        l.weight !== undefined &&
                        (!Number.isFinite(l.weight) || l.weight <= 0),
                    )
                  )
                    throw new Error("Enter positive weights.");
                  const result = await ctx.remote!.execute((api) =>
                    api.cost({
                      operationId: operation,
                      totalCents: moneyCents(amount),
                      mode: mode === "equal" ? "equal" : "weighted",
                      currency,
                      lines,
                    }),
                  );
                  show(
                    result.lines
                      .map(
                        (l) =>
                          l.collectionEntryId +
                          " · " +
                          (l.amountCents / 100).toFixed(2) +
                          " " +
                          result.currency +
                          " · " +
                          l.transactionId,
                      )
                      .join("\n"),
                  );
                  ctx.updated();
                },
                () => {
                  renew(ctx.io.id());
                  reset();
                },
              )
            }
          />
          <Text selectable style={s.meta}>
            {receipt}
          </Text>
        </>
      )}
    </>
  );
}

export function Audit({ ctx }: { ctx: Context }) {
  const remote = ctx.remote!;
  const [id, set] = useState(""),
    [area, select] = useState(""),
    [latest, toggle] = useState(false),
    [text, edit] = useState("");
  const [preview, review] = useState<{
    input: PreviewStorageAuditInput;
    result: StorageAuditPreview;
  }>();
  return (
    <Load
      id="storage"
      load={(signal) => remote.execute((api) => api.containers(), signal)}
    >
      {(items) => {
        const container = items.find((i) => i.id === id);
        return (
          <>
            <Text style={s.meta}>
              Audit a compartment without moving any copies. Enter one line per
              slot using the zero-based slot number and physical copy ID,
              separated by a comma.
            </Text>
            <Choice
              values={Object.fromEntries(items.map((i) => [i.id, i.name]))}
              value={id}
              set={(v) => {
                set(v);
                select("");
                review(undefined);
              }}
            />
            {container && (
              <Choice
                values={Object.fromEntries(
                  container.compartments.map((i) => [i.id, i.label]),
                )}
                value={area}
                set={(v) => {
                  select(v);
                  review(undefined);
                }}
              />
            )}
            <Toggle
              label="Use latest binder scan"
              value={latest}
              set={(v) => {
                toggle(v);
                review(undefined);
              }}
            />
            {!latest && (
              <Field
                label="Observed slots"
                placeholder="0,copy-id"
                multiline
                value={text}
                onChangeText={(v) => {
                  review(undefined);
                  edit(v);
                }}
              />
            )}
            <Button
              title="Preview audit"
              disabled={ctx.busy || !area}
              onPress={() =>
                ctx.perform(
                  async () => {
                    const observations = latest
                      ? undefined
                      : text
                          .trim()
                          .split(/\r?\n/)
                          .filter(Boolean)
                          .map((line) => {
                            const [index, entry, extra] = line
                              .split(",")
                              .map((s) => s.trim());
                            if (
                              !/^\d+$/.test(index) ||
                              !entry ||
                              extra !== undefined
                            )
                              throw new Error(
                                "Expected slot number and copy ID.",
                              );
                            return {
                              slotIndex: +index,
                              compartmentId: area,
                              collectionEntryId: entry,
                            };
                          });
                    const input = previewStorageAuditSchema.parse({
                      containerId: id,
                      compartmentId: area,
                      source: latest ? "latest-binder-scan" : "manual",
                      observations,
                    });
                    review({
                      input,
                      result: await remote.execute((api) => api.audit(input)),
                    });
                  },
                  () => {},
                )
              }
            />
            {preview && (
              <>
                <Text style={s.text}>
                  {Object.entries(preview.result.summary)
                    .map(([k, v]) => v + " " + k)
                    .join(" · ")}
                </Text>
                {preview.result.issues.map((issue, i) => (
                  <Text key={i} style={s.meta}>
                    {issue}
                  </Text>
                ))}
                {preview.result.items.map((item, i) => (
                  <Row
                    key={i}
                    title={
                      item.compartmentLabel +
                      " #" +
                      item.slotIndex +
                      " · " +
                      item.status
                    }
                    detail={
                      (item.expectedName ?? "Empty") +
                      " → " +
                      (item.observedName ?? "Empty")
                    }
                  />
                ))}
                <Confirm
                  title="Save audit"
                  disabled={!preview.result.valid || ctx.busy}
                  action={() =>
                    ctx.perform(
                      async () => {
                        await remote.execute((api) =>
                          api.audit(preview.input, true),
                        );
                      },
                      () => {
                        ctx.report({ notice: "Audit saved." });
                        review(undefined);
                      },
                    )
                  }
                />
              </>
            )}
          </>
        );
      }}
    </Load>
  );
}
