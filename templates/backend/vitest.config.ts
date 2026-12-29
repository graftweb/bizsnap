import { defineConfig } from "vitest/config";

// Its own config, so that vitest run here does not pick up a parent directory's (the repository's, in examples/).
export default defineConfig({
  test: { include: ["test/**/*.test.ts"] },
});
