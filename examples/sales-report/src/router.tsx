import { createBrowserRouter } from "react-router";
import { RouteError } from "./routes/error";

// "/" here is /sales-report in the Shell; the widget is mounted on a dashboard from /widgets/win-rate.
export const router = createBrowserRouter([
  { path: "/", lazy: () => import("./routes/report"), ErrorBoundary: RouteError },
  { path: "/widgets/win-rate", lazy: () => import("./routes/widget-win-rate"), ErrorBoundary: RouteError },
]);
