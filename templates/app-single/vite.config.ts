import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import graft from "@graftweb/vite-plugin";

export default defineConfig({
  base: "/",
  build: { target: "es2022" },
  plugins: [react(), tailwindcss(), graft({ out: "apps/example.pending.widget.graft" })],
});
