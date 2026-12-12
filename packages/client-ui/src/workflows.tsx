"use client";
import { useState } from "react";
import { Text, View } from "react-native";
import {
  calculateGrading,
  emptyGradingCosts,
  gradingCalculationInputSchema,
  type DeckCheckoutSession,
  type UserProfile,
} from "@tcg/api-types";
import type {
  Client,
  Snapshot,
  SimulationHistory,
  AppleRoute,
} from "@tcg/client-runtime";
import type { Perform } from "./explorer";
import { Button, Field, Loading, Row, styles as s, useLoad } from "./ui";
type Remote = NonNullable<Client["remote"]>;
type Actions = { remote: Remote; perform: Perform; busy: boolean };

export function Account(props: Actions & { end: () => void }) {
  const profile = useLoad("account", props.remote.profile);
  if (!profile.value) return <Loading {...profile} />;
  return (
    <EditProfile {...props} profile={profile.value} refresh={profile.retry} />
  );
}
function EditProfile({
  remote,
  perform,
  busy,
  end,
  profile,
  refresh,
}: Actions & { profile: UserProfile; end: () => void; refresh: () => void }) {
  const [username, user] = useState(profile.username ?? "");
  const [email, mail] = useState(profile.email);
  const [password, pass] = useState("");
  const [next, change] = useState("");
  const [repeat, confirm] = useState("");
  const [deleting, remove] = useState(false);
  const [confirmation, check] = useState("");
  const [success, setSuccess] = useState(false);
  const dirty =
    username.trim() !== (profile.username ?? "") ||
    email.trim() !== profile.email;
  return (
    <>
      <View style={s.panel}>
        <Field
          label="Username"
          autoCapitalize="none"
          autoCorrect={false}
          value={username}
          onChangeText={user}
        />
        <Field
          label="Email"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          value={email}
          onChangeText={mail}
        />
        <Button
          title="Save profile"
          disabled={!dirty || busy || !email.trim() || !username.trim()}
          onPress={() =>
            perform(
              () =>
                remote.account({
                  type: "update",
                  data: { username: username.trim(), email: email.trim() },
                }),
              refresh,
            )
          }
        />
      </View>
      <View style={s.panel}>
        <Text style={s.heading}>
          {deleting ? "Delete account" : "Change password"}
        </Text>
        <Field
          label="Current password"
          autoComplete="current-password"
          secureTextEntry
          value={password}
          onChangeText={pass}
        />
        {deleting ? (
          <>
            <Text style={s.text}>
              Permanently delete this account and its server data. Type DELETE
              to confirm.
            </Text>
            <Field
              label="Confirmation"
              value={confirmation}
              onChangeText={check}
              autoCorrect={false}
            />
            <Button
              disabled={busy || !password || confirmation !== "DELETE"}
              title="Permanently delete account"
              onPress={() =>
                perform(() => remote.account({ type: "delete", password }), end)
              }
            />
          </>
        ) : (
          <>
            <Field
              label="New password (8 or more characters)"
              autoComplete="new-password"
              secureTextEntry
              value={next}
              onChangeText={change}
            />
            <Field
              label="Repeat new password"
              secureTextEntry
              value={repeat}
              onChangeText={confirm}
            />
            {repeat.length > 0 && next !== repeat && (
              <Text style={s.meta}>Passwords do not match.</Text>
            )}
            {success && <Text style={s.notice}>Password changed.</Text>}
            <Button
              title="Save password"
              disabled={busy || !password || next.length < 8 || repeat !== next}
              onPress={() =>
                perform(
                  () =>
                    remote.account({
                      type: "password",
                      data: { currentPassword: password, newPassword: next },
                    }),
                  () => {
                    pass("");
                    change("");
                    confirm("");
                    setSuccess(true);
                  },
                )
              }
            />
          </>
        )}
        <Button
          quiet
          disabled={busy}
          title={deleting ? "Cancel" : "Delete account…"}
          onPress={() => {
            remove(!deleting);
            check("");
            pass("");
            change("");
            confirm("");
            setSuccess(false);
          }}
        />
      </View>
    </>
  );
}

export function DeckCheckout({
  remote,
  busy,
  perform,
  id,
  snapshot,
}: Actions & { id: string; snapshot: Snapshot }) {
  const active = useLoad(id, (signal) => remote.activeCheckout(id, signal));
  const [receipt, setReceipt] = useState<DeckCheckoutSession>();
  const [note, edit] = useState("");
  if (active.value === undefined) return <Loading {...active} />;
  const session = receipt ?? active.value;
  const out = session?.status === "checked_out";
  const locations = new Map(
    snapshot.binders.flatMap((b) =>
      b.cards.map(
        (item) => [item.id, { binder: b.name, card: item.card.name }] as const,
      ),
    ),
  );
  return (
    <View style={s.panel}>
      <Text style={s.heading}>
        {out
          ? "Pull list"
          : session
            ? "Return these cards"
            : "Check out this deck"}
      </Text>
      {!!session?.note && <Text style={s.meta}>{session.note}</Text>}
      {session?.allocations.map((a) => {
        const item = locations.get(a.collectionEntryId);
        return (
          <Row
            key={a.id}
            title={a.quantity + " × " + (item?.card ?? a.collectionEntryId)}
            detail={[
              item?.binder ?? "Check binder location",
              a.containerId,
              a.compartmentId,
              a.slotIndex != null ? "Slot " + (a.slotIndex + 1) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          />
        );
      })}
      {!out && (
        <Field
          label="Checkout note (optional)"
          maxLength={500}
          value={note}
          onChangeText={edit}
        />
      )}
      <Button
        title={out ? "Check in and release copies" : "Reserve available copies"}
        disabled={busy}
        onPress={() =>
          perform(
            async () => {
              const next = await remote.checkout(
                id,
                out ? { type: "checkin" } : { type: "checkout", note },
              );
              setReceipt(next);
              edit("");
            },
            () => {},
          )
        }
      />
      <Button
        quiet
        disabled={busy}
        title="Recheck availability"
        onPress={() => {
          setReceipt(undefined);
          active.retry();
        }}
      />
    </View>
  );
}

export function Finance({ remote }: { remote: Remote }) {
  const result = useLoad("finances", remote.finances);
  if (!result.value) return <Loading {...result} />;
  const { summary, performance } = result.value;
  return (
    <View style={s.panel}>
      <Text style={s.heading}>Cash flow by currency</Text>
      {summary.byCurrency.map((m) => (
        <Row
          key={m.currency}
          title={m.currency + " " + m.profitLoss.toFixed(2)}
          detail={
            "Spent " +
            m.totalSpent.toFixed(2) +
            " · Earned " +
            m.totalEarned.toFixed(2)
          }
        />
      ))}
      {performance.byCurrency.map((m) => (
        <Row
          key={m.currency}
          title={
            m.currency + " " + m.realizedProfit.toFixed(2) + " realized profit"
          }
          detail={
            m.costedSaleCount +
            " of " +
            m.saleCount +
            " sales with cost basis · Fees " +
            m.fees.toFixed(2) +
            " · Shipping " +
            m.shippingCost.toFixed(2)
          }
        />
      ))}
      {!summary.transactionCount && (
        <Text style={s.meta}>No recorded cash flow yet.</Text>
      )}
    </View>
  );
}

export function Grading() {
  const [input, set] = useState<Record<string, string>>({});
  function field(name: string, label: string, integer = false) {
    return (
      <Field
        key={name}
        label={label}
        keyboardType={integer ? "number-pad" : "decimal-pad"}
        value={input[name] ?? ""}
        placeholder={name.startsWith("price") ? "Unknown" : "0"}
        onChangeText={(text) => set({ ...input, [name]: text })}
      />
    );
  }
  const costs = { ...emptyGradingCosts };
  const labels = {
    grading: "Grading fee",
    shipping: "Shipping",
    insurance: "Insurance",
    upcharge: "Upcharge",
    sellingFeePercent: "Graded sale fee (%)",
    sellingFixed: "Fixed graded fee",
    rawSellingFeePercent: "Raw sale fee (%)",
    rawSellingFixed: "Fixed raw fee",
  };
  const keys = Object.keys(costs) as Array<keyof typeof costs>;
  for (const key of keys) costs[key] = Number(input[key] || 0);
  const grades = [8, 9, 10];
  const parsed = gradingCalculationInputSchema.safeParse({
    rawValue: Number(input.raw || 0),
    costs,
    outcomes: grades.map((grade) => ({
      key: String(grade),
      label: "Grade " + grade,
      grade,
      source: "Manual",
      price: input["price" + grade]?.trim()
        ? Number(input["price" + grade])
        : undefined,
      population: Number(input["population" + grade] || 0),
    })),
  });
  const result = parsed.success ? calculateGrading(parsed.data) : null;
  return (
    <>
      <Text style={s.meta}>
        Use one currency throughout. These estimates use the submitted
        population for grades 8–10. Individual results can differ.
      </Text>
      <View style={s.panel}>
        {result ? (
          <>
            <Text style={s.heading}>
              {result.expectedGain == null
                ? "Enter prices and populations"
                : "Expected gain vs. raw " + result.expectedGain.toFixed(2)}
            </Text>
            <Text style={s.meta}>
              Costs {result.totalCost.toFixed(2)} · Raw net{" "}
              {result.rawNet.toFixed(2)} · Break-even{" "}
              {result.breakEven ?? "unknown"}
            </Text>
            {result.rows.map((row) => (
              <Text style={s.text} key={row.key}>
                {row.label} ·{" "}
                {row.gain == null
                  ? "Missing price"
                  : row.gain.toFixed(2) + " gain vs. raw"}
              </Text>
            ))}
          </>
        ) : (
          <Text style={s.meta}>
            Check the amounts. Populations must be whole numbers and percentages
            must be between 0 and 100.
          </Text>
        )}
      </View>
      <View style={s.panel}>
        {field("raw", "Raw value")}
        {keys.map((key) => field(key, labels[key]))}
      </View>
      {grades.map((g) => (
        <View key={g} style={s.panel}>
          {field("price" + g, "Grade " + g + " price")}
          {field("population" + g, "Grade " + g + " population", true)}
        </View>
      ))}
    </>
  );
}

const appleScreens: Partial<Record<AppleRoute, string>> = {
  scanner: "Camera and binder scanner",
  packs: "Open packs",
  games: "Download games and offline catalogs",
  operations: "Inventory and reconciliation",
  grading: "Grading workspace",
  prices: "Prices and sales",
  decks: "Deck builder",
  collections: "Binder pages",
  pokedex: "Pokédex",
  profile: "Profile",
  settings: "iOS settings",
  library: "All iOS tabs",
};
export function AppleTools({
  local,
  pricing,
  open,
  history,
}: {
  local: boolean;
  pricing: boolean;
  open: (route: AppleRoute) => void;
  history: () => void;
}) {
  return (
    <>
      <Text style={s.label}>iOS tools</Text>
      {(Object.keys(appleScreens) as AppleRoute[]).map((route) => {
        if (
          (!local && route === "games") ||
          (local && route === "profile") ||
          (!pricing && (route === "prices" || route === "grading"))
        )
          return null;
        return (
          <Row
            key={route}
            title={appleScreens[route]!}
            onPress={() => open(route)}
          />
        );
      })}
      {local && <Row title="Simulation history" onPress={history} />}
    </>
  );
}
export function Simulations({
  load,
}: {
  load: (signal: AbortSignal) => Promise<SimulationHistory>;
}) {
  const result = useLoad("simulations", load);
  const [expanded, expand] = useState("");
  if (!result.value) return <Loading {...result} />;
  const { sessions, favorites } = result.value;
  return (
    <>
      <Text style={s.meta}>
        Simulated pulls are separate from owned cards and sealed inventory.
      </Text>
      {!sessions.length && (
        <Text style={s.text}>No simulations saved yet.</Text>
      )}
      {sessions.map((item) => (
        <View key={item.id}>
          <Row
            title={item.packLabel}
            detail={
              item.openedAt.slice(0, 10) + " · " + item.packs.length + " packs"
            }
            onPress={() => expand(expanded === item.id ? "" : item.id)}
          />
          {expanded === item.id &&
            item.packs.map((pack, i) => (
              <Row
                key={i}
                title={"Pack " + (i + 1)}
                detail={pack.map((card) => card.name).join(", ")}
              />
            ))}
        </View>
      ))}
      {!!favorites.length && <Text style={s.heading}>Favorites</Text>}
      {favorites.map((card) => (
        <Row
          key={card.tcg + ":" + card.id}
          title={card.name}
          detail={card.setName}
          image={card.imageUrlSmall ?? card.imageUrl}
        />
      ))}
    </>
  );
}
