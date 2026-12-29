import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = (pkg: string) => fileURLToPath(new URL(`./packages/${pkg}/src/index.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@bizsnap\/manifest$/, replacement: src("manifest") },
      { find: /^@bizsnap\/sdk$/, replacement: src("sdk") },
      { find: /^@bizsnap\/server-sdk$/, replacement: src("server-sdk") },
      { find: /^@bizsnap\/ui$/, replacement: src("ui") },
      { find: /^@bizsnap\/ui\/react$/, replacement: fileURLToPath(new URL("./packages/ui/src/react.tsx", import.meta.url)) },
      { find: /^@bizsnap\/dev$/, replacement: src("dev") },
      { find: /^@bizsnap\/ui\/components$/, replacement: fileURLToPath(new URL("./packages/ui/src/components/index.ts", import.meta.url)) },
    ],
  },
  test: {
    include: [
      "packages/*/test/**/*.test.{ts,tsx}",
      "apps/*/test/**/*.test.{ts,tsx}",
      "services/*/test/**/*.test.ts",
      "platform/*/test/**/*.test.ts",
      "templates/*/test/**/*.test.ts",
      "templates/*/server/test/**/*.test.ts",
      "examples/*/server/test/**/*.test.ts",
      "examples/test/**/*.test.ts",
      "scripts/test/**/*.test.ts",
    ],
  },
});
