import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import graft from "@graftweb/vite-plugin";
import rootstock from "@graftweb/rootstock-cli/vite";

// Where rootstock dev runs: its gateway and its local host (rootstock dev --port, --host-port).
const gateway = "http://localhost:8787";
const localHost = "http://localhost:8788";

export default defineConfig({
  base: "/", // an app is served at the root of its origin: no basename for the router either
  build: { target: "es2022" },
  plugins: [
    react(),
    tailwindcss(),
    // Where bizsnap.json expects the front end; /__graft/dev/sales-report/… binds the routes as the Shell does.
    graft({ out: "apps/acme.sales-report.web.graft", dev: { bind: "/sales-report" } }),
    // vite build also builds the backend in server/, where bizsnap.json expects it.
    rootstock({ dir: "server", out: "backends/acme.sales-report.web.rootstock" }),
  ],
  server: {
    // The simulated host reaches rootstock dev on its own origin (graft.dev.ts).
    proxy: {
      "/__rootstock/": { target: gateway, changeOrigin: true, rewrite: (path) => path.slice("/__rootstock".length) },
      "/__rootstock-host/": { target: localHost, changeOrigin: true, rewrite: (path) => path.slice("/__rootstock-host".length) },
    },
  },
});
