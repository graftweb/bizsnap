import { createBrowserRouter } from "react-router";
import { Root, RouteError } from "./routes/root";

// Each page is a chunk of its own (lazy). App routes are relative to the Shell path the app is bound to:
// "/" here is /orders in the Shell (bizsnap.json routes[].path).
export const router = createBrowserRouter([
  {
    path: "/",
    Component: Root,
    ErrorBoundary: RouteError,
    children: [
      { index: true, lazy: () => import("./routes/orders") },
      { path: "new", lazy: () => import("./routes/order-new") },
      { path: ":id", lazy: () => import("./routes/order") },
    ],
  },
]);
