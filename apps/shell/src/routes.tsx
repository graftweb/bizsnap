import type { RouteObject } from "react-router";
import { AppLayout } from "./layout/AppLayout";
import { AdminPage } from "./pages/Admin";
import { AppsPage } from "./pages/Apps";
import { BoundApp } from "./pages/BoundApp";
import { DashboardPage } from "./dashboard/Dashboard";
import { RouteError } from "./pages/NotFound";
import { SettingsPage } from "./pages/Settings";

/**
 * The Shell's own pages, and everything else for the apps: the catch-all finds the package route the path is
 * below and binds its app there, so a newly installed package needs no new router.
 */
export const routes: RouteObject[] = [
  {
    element: <AppLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: "apps", element: <AppsPage /> },
      { path: "settings", element: <SettingsPage /> },
      { path: "admin/*", element: <AdminPage /> },
      { path: "*", element: <BoundApp /> },
    ],
  },
];
