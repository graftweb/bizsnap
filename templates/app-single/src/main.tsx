import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { GraftProvider } from "@graftweb/react/app";
import { BizSnapProvider } from "@bizsnap/ui/react";
import { App } from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <GraftProvider options={{ fallback: "standalone" }} fallback={null}>
      <BizSnapProvider>
        <App />
      </BizSnapProvider>
    </GraftProvider>
  </StrictMode>,
);
