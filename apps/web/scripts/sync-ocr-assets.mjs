// Copies the pinned collector-number OCR files into public/ocr so the browser
// fetches them byte for byte. The scanner verifies each file's SHA-256 before
// use, and a bundler would otherwise rewrite the worker scripts.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "package.json"));
const fromPackage = (name, file) => path.join(path.dirname(require.resolve(`${name}/package.json`)), file);
const files = {
  "worker.min.js": fromPackage("tesseract.js", "dist/worker.min.js"),
  "tesseract-core-lstm.wasm.js": fromPackage("tesseract.js-core", "tesseract-core-lstm.wasm.js"),
  "eng.traineddata": path.resolve(root, "../server/eng.traineddata"),
};
const target = path.join(root, "public/ocr");
fs.mkdirSync(target, { recursive: true });
for (const [name, source] of Object.entries(files)) fs.copyFileSync(source, path.join(target, name));
console.log(`Synced ${Object.keys(files).length} OCR assets to public/ocr`);
