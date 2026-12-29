import { fileURLToPath } from "node:url";
import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { graftRuntime } from "@graftweb/vite-plugin";
import { defineConfig } from "vite";
import { devGateway } from "./dev/gateway";
import { devPackages } from "./dev/packages-plugin";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
/** A running host backend for VITE_BIZSNAP_API=http, e.g. http://localhost:8787. */
const hostUrl = process.env.BIZSNAP_HOST_URL;

export default defineConfig({
  plugins: [react(), tailwind(), graftRuntime(), devGateway(), devPackages()],
  resolve: {
    alias: {
      "@": here("./src"),
      "@bizsnap/manifest": here("../../packages/manifest/src/index.ts"),
      "@bizsnap/sdk": here("../../packages/sdk/src/index.ts"),
    },
  },
  server: { port: 5180, strictPort: true, ...(hostUrl ? { proxy: { "/api": { target: hostUrl } } } : {}) },
  build: { target: "es2022" },
});
