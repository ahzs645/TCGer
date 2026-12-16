// Run with Node 24 from the TCGer repository after npm ci. Requires only
// public catalog assets. No account, backend or scanner credentials are used.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

const sharp = createRequire(resolve("apps/web/package.json"))("sharp");
const controls = JSON.parse(
  await readFile(new URL("catalog-controls.json", import.meta.url), "utf8"),
);
const providers = {
  pokemon: "assets.tcgdex.net",
  magic: "cards.scryfall.io",
  yugioh: "images.ygoprodeck.com",
};
const games = Object.keys(providers);
if (!process.argv[2])
  throw new Error("Pass a new directory for the recordings.");
if (
  controls.length !== 36 ||
  games.some((g) => controls.filter((c) => c.game === g).length !== 12)
) {
  throw new Error("Expected 12 card images per game.");
}
const output = resolve(process.argv[2]);
const images = [];
for (const { game, expected, url, sha256 } of controls) {
  const link = new URL(url);
  if (link.protocol !== "https:" || link.host !== providers[game])
    throw new Error("Unexpected catalog host");
  await pause(200);
  const response = await fetch(link, {
    signal: AbortSignal.timeout(25000),
    headers: {
      "User-Agent": "TCGer/1.0 (local scanner controls)",
      Accept: "image/*",
    },
  });
  if (!response.ok)
    throw new Error(
      game + " " + expected + " returned HTTP " + response.status,
    );
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(bytes).digest("hex") !== sha256)
    throw new Error(
      game +
        " " +
        expected +
        " has changed. Review the source before comparing results.",
    );
  const jpeg = await sharp(bytes)
    .resize(680, 980, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer();
  images.push("data:image/jpeg;base64," + jpeg.toString("base64"));
  console.log(images.length + "/36 verified");
}
await mkdir(output, { recursive: false });
for (const game of games) {
  const frames = controls.map((row, i) => ({
    game,
    ...(game === row.game ? { expected: row.expected } : { negative: true }),
    duration: 0,
    image: images[i],
  }));
  const file = join(output, game + "-recording.json");
  await writeFile(file, JSON.stringify({ frames }), { flag: "wx" });
  console.log("Wrote " + file);
}
