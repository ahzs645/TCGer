import * as Schema from "effect/Schema";

// Guard the fields used for identity, quantities and privacy decisions. Keep
// provider metadata and unknown response fields for independently updated APIs.
const named = { id: Schema.NonEmptyString, name: Schema.String };
const printing = { ...named, tcg: Schema.NonEmptyString };
const list = (item: Schema.Top) =>
  Schema.Array(Schema.Struct({ ...named, cards: Schema.Array(item) }));

export const validSession = Schema.is(
  Schema.Struct({
    token: Schema.NonEmptyString,
    user: Schema.Struct({ id: Schema.NonEmptyString }),
  }),
);
export const validBinders = Schema.is(
  list(
    Schema.Struct({
      ...printing,
      cardId: Schema.NonEmptyString,
      quantity: Schema.Finite,
      copies: Schema.optional(
        Schema.Array(Schema.Struct({ id: Schema.NonEmptyString })),
      ),
    }),
  ),
);
export const validWishlists = Schema.is(
  list(
    Schema.Struct({
      ...printing,
      externalId: Schema.NonEmptyString,
    }),
  ),
);
export const validPreferences = Schema.is(
  Schema.Struct({
    showPricing: Schema.Boolean,
    showCardNumbers: Schema.Boolean,
  }),
);
export const validResults = Schema.is(Schema.Array(Schema.Struct(printing)));

export function checked<A>(
  value: A,
  valid: (value: unknown) => boolean,
  resource: string,
): A {
  if (!valid(value))
    throw new Error(
      "The server returned invalid " +
        resource +
        ". Refresh or check the server version.",
    );
  return value;
}
