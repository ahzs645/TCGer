import assert from "node:assert/strict";
import test from "node:test";

import { conditionCode, conditionDraft, conditionScore } from "./helpers";

test("stored condition spellings map to the editor's codes", () => {
  assert.equal(conditionCode("Near Mint"), "NM");
  assert.equal(conditionCode(" lightly played "), "LP");
  assert.equal(conditionCode("Heavily Played"), "HP");
  assert.equal(conditionCode("NM"), "NM");
  assert.equal(conditionCode("Mint"), "MINT");
  assert.equal(conditionCode("Excellent"), null);
  assert.equal(conditionCode(undefined), null);
});

test("the editor keeps a spelling it has no code for", () => {
  assert.equal(conditionDraft("Moderately Played"), "MP");
  assert.equal(conditionDraft("Excellent"), "Excellent");
  assert.equal(conditionDraft(null), "NM");
});

test("conditions sort by meaning whichever spelling stored them", () => {
  assert.ok(conditionScore("Near Mint") < conditionScore("Lightly Played"));
  assert.equal(conditionScore("Near Mint"), conditionScore("NM"));
  assert.ok(conditionScore("Excellent") > conditionScore("Damaged"));
});
