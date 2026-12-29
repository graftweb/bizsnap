import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { GraftProvider } from "@graftweb/react/app";
import { BizSnapProvider } from "@bizsnap/ui/react";
import { router } from "./router";
import "./index.css";

// GraftProvider connects to the Shell (fallback "standalone": a local stand-in when opened outside a host);
// BizSnapProvider applies the Shell's theme. The Shell binds the app's routes to its URL: no basename here.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <GraftProvider options={{ fallback: "standalone" }} fallback={null}>
      <BizSnapProvider>
        <RouterProvider router={router} />
      </BizSnapProvider>
    </GraftProvider>
  </StrictMode>,
);
