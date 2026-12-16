import assert from "node:assert/strict";
import test from "node:test";

import { resolveTitle } from "./metadata";

test("a page title is formatted by the nearest template above it", () => {
  assert.equal(resolveTitle([]), "TCGer");
  assert.equal(resolveTitle([{ title: "Collections" }]), "Collections · TCGer");
  assert.equal(resolveTitle([undefined, { title: "Collections" }]), "Collections · TCGer");
});

test("a layout's template applies below it and never to its own default", () => {
  const demo = { title: { default: "TCGer Demo", template: "%s · TCGer Demo" } };
  assert.equal(resolveTitle([demo]), "TCGer Demo · TCGer");
  assert.equal(resolveTitle([demo, { title: "Dashboard" }]), "Dashboard · TCGer Demo");
  assert.equal(resolveTitle([demo, {}, { title: "Sets" }]), "Sets · TCGer Demo");
});

test("an absolute title ignores every template", () => {
  assert.equal(resolveTitle([{ title: { default: "x", absolute: "Exactly this" } }]), "Exactly this");
});
