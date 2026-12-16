import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
export default defineConfig({
  root,
  resolve: { alias: {
    "@": `${root}apps/web/src`,
    "@tcg/api-types": `${root}packages/api-types/src/index.ts`,
  } },
  test: {
    environment: "node",
    include: ["apps/web/src/lib/api/health-features.test.ts", "apps/web/src/lib/api/server.api-contract.test.ts", "apps/server/src/api/routes/server.api-contract.test.ts"],
    restoreMocks: true,
    testTimeout: 10000,
  },
});
