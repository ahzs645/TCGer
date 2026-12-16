import assert from "node:assert/strict";
import test from "node:test";

import { resolveTitle } from "./metadata";

const page = (depth: number, title?: string) => ({ depth, metadata: title ? { title } : undefined });

test("a page title is formatted by the root template", () => {
  assert.equal(resolveTitle([], page(1)), "TCGer");
  assert.equal(resolveTitle([], page(1, "Collections")), "Collections \u00b7 TCGer");
  assert.equal(resolveTitle([{ depth: 1, metadata: { title: "Collections" } }], page(1)), "Collections \u00b7 TCGer");
});

test("the home page sits beside the root layout, so the root template skips it", () => {
  assert.equal(resolveTitle([], page(0, "Dashboard \u00b7 TCGer")), "Dashboard \u00b7 TCGer");
});

test("a layout's template applies below it, not to its default or its own page", () => {
  const demo = { depth: 1, metadata: { title: { default: "TCGer Demo", template: "%s \u00b7 TCGer Demo" } } };
  assert.equal(resolveTitle([demo], page(1)), "TCGer Demo \u00b7 TCGer");
  assert.equal(resolveTitle([demo], page(1, "Enter")), "Enter \u00b7 TCGer");
  assert.equal(resolveTitle([demo], page(2, "Dashboard")), "Dashboard \u00b7 TCGer Demo");
  assert.equal(resolveTitle([demo, { depth: 2 }], page(4, "Sets")), "Sets \u00b7 TCGer Demo");
});

test("an absolute title ignores every template", () => {
  assert.equal(resolveTitle([], { depth: 1, metadata: { title: { default: "x", absolute: "Exactly this" } } }), "Exactly this");
});
