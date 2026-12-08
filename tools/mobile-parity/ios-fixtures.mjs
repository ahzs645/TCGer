import fs from "node:fs";
import path from "node:path";

// Keep these small canonical fixtures in the XCTest bundle: a simulator or
// physical device cannot rely on the build machine's source checkout path.
export const repositoryFixturePaths = Object.freeze([
  "mobile-parity/fixtures/portable-backup-v2.json",
  "mobile-parity/fixtures/portable-backup-merge-v2.json",
  "mobile-parity/fixtures/grading-calculations.json",
  "docs/scanner-system/examples/star-garden/game-package.json",
  "docs/scanner-system/examples/star-garden/cards.json",
  "docs/scanner-system/examples/star-garden/prices.json",
  "docs/scanner-system/examples/star-garden/packs.json",
  "docs/scanner-system/examples/codex-critters/codex-critters.game-package.json",
  "docs/scanner-system/examples/codex-critters/codex-critters.catalog.json",
]);

export function renderRepositoryFixtures(rootDir) {
  const files = Object.fromEntries(repositoryFixturePaths.map((fixture) => [
    fixture,
    // Encode the original bytes, rather than parse/reformat JSON: package
    // fixtures assert the publisher's byte counts and SHA-256 digests.
    fs.readFileSync(path.join(rootDir, fixture)).toString("base64"),
  ]));
  return `${JSON.stringify({ schemaVersion: 1, files }, null, 2)}\n`;
}
