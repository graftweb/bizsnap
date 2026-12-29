import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { httpApi } from "./api/http";
import { mockApi } from "./api/mock";
import "./index.css";
import { Boot } from "./shell/Boot";

// VITE_BIZSNAP_API=mock: the in-browser backend of src/api/mock.ts with the example packages (the default in
// development until the host backend runs locally).
const useMock = (import.meta.env.VITE_BIZSNAP_API ?? (import.meta.env.DEV ? "mock" : "http")) === "mock";
const api = useMock ? mockApi() : httpApi();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Boot api={api} />
  </StrictMode>,
);
