import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import graft from "@graftweb/vite-plugin";

export default defineConfig({
  base: "/", // an app is served at the root of its origin: no basename for the router either
  build: { target: "es2022" },
  plugins: [
    react(),
    tailwindcss(),
    graft({
      // Where bizsnap.json expects the front end.
      out: "apps/example.orders.web.graft",
      // /__graft/dev/orders/… binds the app's routes as the Shell does (bizsnap.json routes[].path).
      dev: { bind: "/orders" },
    }),
  ],
});
