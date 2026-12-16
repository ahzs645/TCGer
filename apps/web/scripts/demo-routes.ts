// The static demo is hosted without a server, so every demo route needs its own
// index.html for direct visits and reloads. Each one is the same app shell; the
// router reads the address once it loads.
import { cpSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";

import { getStaticSetParams } from "../src/lib/sets/static-params";

const root = path.resolve(__dirname, "..");
const out = path.join(root, "out");
const shell = path.join(out, "index.html");
if (!existsSync(shell)) throw new Error("Run the demo build before generating its routes");

function pageDirectories(directory: string, prefix = ""): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) found.push(...pageDirectories(path.join(directory, entry.name), `${prefix}/${entry.name}`));
    else if (entry.name === "page.tsx") found.push(prefix);
  }
  return found;
}

async function main() {
  const routes = new Set<string>();
  const sets = await getStaticSetParams();
  for (const route of pageDirectories(path.join(root, "app/demo"), "/demo")) {
    if (!route.includes("[")) routes.add(route);
    else if (route === "/demo/sets/[tcg]/[setCode]") {
      for (const { tcg, setCode } of sets) routes.add(`/demo/sets/${tcg}/${setCode}`);
    }
    // Other dynamic demo routes (shared binders) resolve through the host's 404 fallback.
  }
  for (const route of routes) {
    const directory = path.join(out, route);
    mkdirSync(directory, { recursive: true });
    cpSync(shell, path.join(directory, "index.html"));
  }
  console.log(`Wrote ${routes.size} demo route entries`);
}

void main();
