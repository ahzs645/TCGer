import assert from "node:assert/strict";
import test from "node:test";

import {
  DEMO_CARDS,
  isSyntheticDemoCardId,
  splitDemoPrintingCode,
} from "./demo-cards";

test("splits demo printing codes into routable set and collector values", () => {
  assert.deepEqual(splitDemoPrintingCode("MH2-138"), {
    setCode: "MH2",
    collectorNumber: "138",
  });
  assert.deepEqual(splitDemoPrintingCode("LOB-070"), {
    setCode: "LOB",
    collectorNumber: "070",
  });
});

test("leaves a set-only demo code intact", () => {
  assert.deepEqual(splitDemoPrintingCode("PROMO"), {
    setCode: "PROMO",
  });
});

test("recognizes only seeded demo card identifiers", () => {
  assert.equal(isSyntheticDemoCardId("mtg-004"), true);
  assert.equal(isSyntheticDemoCardId("external-card-004"), false);
});

test("sample cards carry art for their printing, except Yu-Gi-Oh!", () => {
  for (const card of DEMO_CARDS) {
    if (card.tcg === "yugioh") assert.equal(card.imageUrl, undefined);
    else
      assert.match(
        card.imageUrl ?? "",
        /^https:\/\/(cards\.scryfall\.io|assets\.tcgdex\.net|images\.pokemontcg\.io)\//,
        card.name,
      );
  }
});
