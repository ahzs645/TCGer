// Deterministic scanner test inputs. Run make-scanner-recordings.mjs first.
// No external access, camera frames or previous model predictions are used.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
const sharp = createRequire(resolve("frontend/package.json"))("sharp");

const directory = process.argv[2];
if (!directory) throw Error("Pass the catalog recording directory.");
const controls = JSON.parse(
  await readFile(new URL("catalog-controls.json", import.meta.url), "utf8"),
);
const source = JSON.parse(
  await readFile(join(directory, "magic-recording.json"), "utf8"),
).frames;
if (
  source.length !== controls.length ||
  source.some(
    (f, i) =>
      f.game !== "magic" ||
      f.expected !==
        (controls[i].game === "magic" ? controls[i].expected : undefined) ||
      !f.image.startsWith("data:image/jpeg;base64,"),
  )
)
  throw Error("Regenerate the public catalog recordings first.");
const output = join(directory, "stress");
await mkdir(output);
const write = (name, content) =>
  writeFile(join(output, name), content, { flag: "wx" });
const w = 420,
  h = 590;
const effects = ["glare", "sleeve", "foil"];
function light(kind) {
  // Soft white reflection, tinted sleeve with a seam, or spectral streaks.
  const pixels = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = x / w,
        v = y / h,
        offset = (y * w + x) * 4;
      const stripe = (center, width) =>
        Math.exp(-(((u + 0.58 * v - center) / width) ** 2));
      let rgb = [255, 255, 255],
        alpha = 0.92 * stripe(0.74, 0.093);
      if (kind === "foil") {
        const phase = 13 * u + 7 * v;
        rgb = [0, 1, 2].map(
          (c) => 128 + 127 * Math.cos(phase + (2 * Math.PI * c) / 3),
        );
        alpha = 0.1 + 0.22 * (stripe(0.58, 0.21) + stripe(1.12, 0.14));
      } else if (kind === "sleeve") {
        rgb = [213, 231, 254];
        alpha =
          0.085 + 0.24 * stripe(0.45, 0.16) + (x >= 8 && x < 11 ? 0.42 : 0);
      }
      for (let c = 0; c < 3; c++) pixels[offset + c] = Math.round(rgb[c]);
      pixels[offset + 3] = Math.round(255 * alpha);
    }
  return { input: pixels, raw: { width: w, height: h, channels: 4 } };
}
const masks = effects.map(light);
const frames = [];
for (const item of source) {
  const input = Buffer.from(item.image.split(",")[1], "base64");
  const variants = [];
  for (const [j, kind] of effects.entries()) {
    const pad = kind === "sleeve" ? 13 : 0;
    const base = await sharp(input)
      .resize(w - 2 * pad, h - 2 * pad, { fit: "fill" })
      .extend({
        top: pad,
        bottom: pad,
        left: pad,
        right: pad,
        background: "#283952",
      })
      .png()
      .toBuffer();
    variants.push(
      await sharp(base).composite([masks[j]]).jpeg({ quality: 88 }).toBuffer(),
    );
  }
  frames.push(variants);
}
const pages = [];
for (const game of ["pokemon", "magic", "yugioh"]) {
  const own = controls.flatMap((c, i) => (c.game === game ? [i] : []));
  const other = controls.flatMap((c, i) => (c.game !== game ? [i] : []));
  // 48 mixed frames and 60 additional negatives fit the app's 60-frame
  // limit. Every other-game input is used exactly once per condition.
  const tests = [],
    negatives = [];
  for (const j of effects.keys()) {
    const mixed = [
      ...other.slice(j * 2, j * 2 + 2),
      ...other.slice(12 + j * 2, 14 + j * 2),
    ];
    for (const i of [...own, ...other]) {
      const correct = controls[i].game === game;
      const rows = correct || mixed.includes(i) ? tests : negatives;
      rows.push({
        game,
        ...(correct ? { expected: controls[i].expected } : { negative: true }),
        duration: 0,
        image: "data:image/jpeg;base64," + frames[i][j].toString("base64"),
      });
    }
  }
  await write(game + "-stress.json", JSON.stringify({ frames: tests }));
  await write(game + "-negatives.json", JSON.stringify({ frames: negatives }));
  for (const size of [2, 3, 4]) {
    const slots = [],
      layers = [];
    for (let i = 0; i < size * size; i++) {
      const empty = i === size * size - 1,
        wrong = size > 2 && i === size * size - 2;
      const row = wrong ? other[size] : own[i % own.length];
      slots.push({
        slot: i,
        condition: empty ? "empty" : wrong ? "wrong game" : effects[i % 3],
        expected: empty || wrong ? null : controls[row].expected,
      });
      if (!empty)
        layers.push({
          input: frames[row][i % 3],
          left: w * (i % size),
          top: h * Math.floor(i / size),
        });
    }
    const file = game + "-" + size + "x" + size + ".jpg";
    const page = await sharp({
      create: {
        width: w * size,
        height: h * size,
        channels: 3,
        background: "#454749",
      },
    })
      .composite(layers)
      .jpeg({ quality: 90 })
      .toBuffer();
    await write(file, page);
    pages.push({ file, game, size, slots });
  }
}
await write("pages.json", JSON.stringify(pages, null, 2));
console.log("Wrote six recordings and nine labeled binder pages in", output);
