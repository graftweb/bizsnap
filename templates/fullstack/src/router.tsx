import { createBrowserRouter } from "react-router";
import { Root, RouteError } from "./routes/root";

// Each page is a chunk of its own (lazy). "/" here is /inventory in the Shell (bizsnap.json routes[].path).
export const router = createBrowserRouter([
  {
    path: "/",
    Component: Root,
    ErrorBoundary: RouteError,
    children: [
      { index: true, lazy: () => import("./routes/items") },
      { path: ":sku", lazy: () => import("./routes/item") },
    ],
  },
]);
