import { defineConfig, devices } from "@playwright/test";

const PORT = 5181;

/**
 * The production build of the Shell (with the in-browser backend), its apps on the public Graft runtime origin
 * (https://{app}.graftrun.top), and the security headers the host backend gives the Shell's page: what the browser
 * allows and refuses in production. Needs the network. npm run e2e:prod -w @bizsnap/shell
 */
export default defineConfig({
  testDir: "e2e-prod",
  timeout: 90_000,
  retries: process.env.CI ? 1 : 0,
  // Behind a TLS-intercepting proxy, Chromium and Firefox do not trust its CA: PW_IGNORE_HTTPS_ERRORS=1.
  use: { baseURL: "http://localhost:" + PORT, trace: "retain-on-failure", ignoreHTTPSErrors: !!process.env.PW_IGNORE_HTTPS_ERRORS },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // The runtime's service worker fetches outside the page, where ignoreHTTPSErrors does not reach.
        launchOptions: { args: process.env.PW_IGNORE_HTTPS_ERRORS ? ["--ignore-certificate-errors"] : [] },
      },
    },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: {
    command: "npx vite build --outDir dist-prod-check --emptyOutDir && npx vite preview --outDir dist-prod-check --port " + PORT + " --strictPort",
    url: "http://localhost:" + PORT,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
    env: { VITE_BIZSNAP_API: "mock", VITE_CONFIG_NATIVE_IGNORE_WARNING: "true" },
  },
});
