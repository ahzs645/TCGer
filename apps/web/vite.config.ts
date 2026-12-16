import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite-plus";

import { createRequestHandler, runtimeConfigScript } from "./server/handlers.mjs";
import { toWebRequest, sendWebResponse } from "./server/node-adapter.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(root, "../..");
const emptyModule = path.join(root, "src/lib/empty-module.js");
// Shared packages import react-native too, so the alias must not depend on
// which workspace the importing file belongs to.
const reactNativeWeb = path.dirname(createRequire(import.meta.url).resolve("react-native-web/package.json"));

// The demo is published beneath the marketing site, so it is built with a
// base path and without the server routes the hosted app relies on.
// Server-only settings Next.js used to fix at build time through its config.
const serverSettings = new Set(["BACKEND_API_ORIGIN", "LOCAL_BACKEND_PROXY_PATH"]);
const isDemoExport = process.env.DEMO_EXPORT === "true";
const basePath = (process.env.BASE_PATH ?? "").replace(/\/+$/, "");

/** Serves the same auth, proxy and redirect routes as the production server. */
function serverRoutes(env: Record<string, string | undefined>): Plugin {
  return {
    name: "tcger-server-routes",
    // Development only: the built index.html keeps its placeholder so the
    // production server can fill in the container's own settings at start.
    apply: "serve",
    configureServer(server) {
      const handle = createRequestHandler(env);
      server.middlewares.use(async (req, res, next) => {
        try {
          const response = await handle(toWebRequest(req));
          if (!response) return next();
          await sendWebResponse(res, response);
        } catch (error) {
          // An unreachable upstream is a bad gateway, as in production, not a
          // dev-server failure to cover the page with.
          server.config.logger.warn(`[server routes] ${req.method} ${req.url}: ${String(error)}`);
          if (res.headersSent) return void res.end();
          res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Upstream request failed");
        }
      });
    },
    transformIndexHtml(html) {
      return html.replace("<!--tcger-runtime-config-->", runtimeConfigScript(env));
    },
  };
}

/**
 * Records the build's public settings beside the server so the container
 * proxies to the same origins the bundle was compiled for unless runtime
 * environment variables say otherwise. Kept out of dist/, which is served.
 */
function serverDefaults(values: Record<string, string>): Plugin {
  return {
    name: "tcger-server-defaults",
    apply: "build",
    closeBundle() {
      fs.writeFileSync(path.join(root, "server/build-env.json"), `${JSON.stringify(values, null, 2)}\n`);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, root, ""), ...process.env };
  // Client code keeps reading process.env.NEXT_PUBLIC_*, so existing .env
  // files and deployment variables continue to apply unchanged.
  const publicEnv = Object.fromEntries(
    Object.entries(env).filter(([name]) => name.startsWith("NEXT_PUBLIC_")),
  );
  publicEnv.NEXT_PUBLIC_DEMO_EXPORT = isDemoExport ? "true" : "false";
  publicEnv.NEXT_PUBLIC_BASE_PATH = basePath;
  publicEnv.NODE_ENV = mode === "development" ? "development" : "production";

  return {
    root,
    base: `${basePath}/`,
    envDir: root,
    plugins: [
      react(),
      ...(isDemoExport
        ? []
        : [
            serverRoutes(env),
            serverDefaults(
              Object.fromEntries(
                Object.entries(env).filter(
                  (entry): entry is [string, string] =>
                    typeof entry[1] === "string" &&
                    (entry[0].startsWith("NEXT_PUBLIC_") || serverSettings.has(entry[0])),
                ),
              ),
            ),
          ]),
    ],
    define: {
      "process.env": JSON.stringify(publicEnv),
    },
    resolve: {
      alias: [
        { find: /^@\//, replacement: `${path.join(root, "src")}/` },
        { find: /^react-native$/, replacement: reactNativeWeb },
        // @huggingface/transformers conditionally requires Node-only packages;
        // the browser uses ONNX Runtime Web instead.
        { find: /^sharp$/, replacement: emptyModule },
        { find: /^onnxruntime-node$/, replacement: emptyModule },
        // The shared types package publishes CommonJS, which the dev server cannot
        // serve to browsers as-is. Its TypeScript source works in dev and build.
        { find: /^@tcg\/api-types$/, replacement: path.join(repoRoot, "packages/api-types/src/index.ts") },
        // The pack submodule is consumed as TypeScript source.
        {
          find: /^@tcg\/pack-core\/experience$/,
          replacement: path.join(repoRoot, "packages/pack-core/src/experience/index.ts"),
        },
        {
          find: /^@tcg\/pack-core$/,
          replacement: path.join(repoRoot, "packages/pack-core/src/index.ts"),
        },
      ],
      extensions: [".web.tsx", ".web.ts", ".web.js", ".mjs", ".js", ".mts", ".ts", ".jsx", ".tsx", ".json"],
    },
    server: {
      fs: { allow: [repoRoot] },
    },
    build: {
      outDir: isDemoExport ? "out" : "dist",
      // Keeps the demo's files apart from the marketing site's own assets/.
      assetsDir: "_app",
      sourcemap: false,
      chunkSizeWarningLimit: 4000,
    },
  };
});
