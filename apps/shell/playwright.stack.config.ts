import { defineConfig, devices } from "@playwright/test";

const SHELL_PORT = Number(process.env.SHELL_PORT ?? 5180);

/**
 * The Shell against the whole stack on this machine (scripts/dev.mjs: rootstock serve, the host backend in
 * wrangler dev, Vite), from empty data. npm run e2e:stack -w @bizsnap/shell
 */
export default defineConfig({
  testDir: "e2e-stack",
  timeout: 180_000,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  use: { baseURL: "http://localhost:" + SHELL_PORT, trace: "retain-on-failure", ...devices["Desktop Chrome"] },
  webServer: {
    command: "node ../../scripts/dev.mjs --reset",
    url: "http://localhost:" + SHELL_PORT,
    timeout: 300_000,
    reuseExistingServer: !process.env.CI,
    env: { VITE_CONFIG_NATIVE_IGNORE_WARNING: "true" },
  },
});
