import { defineConfig, devices } from "@playwright/test";

const PORT = 5180;

/**
 * The Shell against its development backend (src/api/mock.ts) and the example packages, with the runtime origin
 * the dev server serves on {app}.localhost.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: "http://localhost:" + PORT, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] }, testIgnore: /mobile\.spec\.ts/ },
    { name: "firefox", use: { ...devices["Desktop Firefox"] }, testIgnore: /mobile\.spec\.ts/ },
    { name: "webkit", use: { ...devices["Desktop Safari"] }, testIgnore: /mobile\.spec\.ts/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec\.ts/ },
    { name: "mobile-webkit", use: { ...devices["iPhone 14"] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: {
    command: "npx vite --port " + PORT,
    url: "http://localhost:" + PORT,
    reuseExistingServer: !process.env.CI,
    env: { VITE_CONFIG_NATIVE_IGNORE_WARNING: "true" },
  },
});
