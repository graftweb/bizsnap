import { createBrowserRouter } from "react-router";
import { Root, RouteError } from "./routes/root";

// "/" here is /crm in the Shell (bizsnap.json routes[].path): /deals/3 is /crm/deals/3, the path notifications use.
export const router = createBrowserRouter([
  {
    path: "/",
    Component: Root,
    ErrorBoundary: RouteError,
    children: [
      { index: true, lazy: () => import("./routes/deals") },
      { path: "deals/new", lazy: () => import("./routes/deal-new") },
      { path: "deals/:id", lazy: () => import("./routes/deal") },
      { path: "customers", lazy: () => import("./routes/customers") },
      { path: "customers/:id", lazy: () => import("./routes/customer") },
    ],
  },
  // The dashboard widget (bizsnap.json widgets[].route): the Shell mounts it isolated, without the app's navigation.
  { path: "/widgets/pipeline", lazy: () => import("./routes/widget-pipeline"), ErrorBoundary: RouteError },
]);
