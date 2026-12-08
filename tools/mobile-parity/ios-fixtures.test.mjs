import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { renderRepositoryFixtures, repositoryFixturePaths } from "./ios-fixtures.mjs";

const rootDir = fileURLToPath(new URL("../../", import.meta.url));

test("bundled iOS repository fixtures preserve every canonical byte", () => {
  const archive = JSON.parse(renderRepositoryFixtures(rootDir));
  assert.equal(archive.schemaVersion, 1);
  assert.equal(repositoryFixturePaths.length, 9);
  assert.deepEqual(Object.keys(archive.files), repositoryFixturePaths);
  for (const [fixture, encoded] of Object.entries(archive.files)) {
    assert.deepEqual(Buffer.from(encoded, "base64"), fs.readFileSync(path.join(rootDir, fixture)), fixture);
  }
});

test("bundled package manifests resolve all assets with unchanged sizes and digests", () => {
  const { files } = JSON.parse(renderRepositoryFixtures(rootDir));
  let checkedAssets = 0;
  for (const manifestPath of repositoryFixturePaths.filter((fixture) => fixture.endsWith("game-package.json"))) {
    const manifest = JSON.parse(Buffer.from(files[manifestPath], "base64"));
    const assets = [manifest.catalog?.asset, manifest.pricing?.asset, manifest.offlinePacks?.manifest].filter(Boolean);
    assert.ok(assets.length > 0, manifestPath);
    for (const asset of assets) {
      const fixture = path.posix.join(path.posix.dirname(manifestPath), asset.url);
      assert.ok(files[fixture], `Missing manifest asset: ${fixture}`);
      const data = Buffer.from(files[fixture], "base64");
      assert.equal(data.length, asset.bytes, fixture);
      assert.equal(createHash("sha256").update(data).digest("hex"), asset.sha256, fixture);
      checkedAssets += 1;
    }
  }
  assert.equal(checkedAssets, 4);
});
