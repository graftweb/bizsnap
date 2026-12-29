import { lazy, Suspense } from "react";
import { NavLink, Navigate, Route, Routes } from "react-router";
import { cn, Skeleton } from "@bizsnap/ui/components";
import { Page } from "../layout/AppLayout";
import { useShell } from "../shell/context";
import { useAdminT, type AdminKey } from "./i18n";

const SECTIONS: { path: string; label: AdminKey; page: React.LazyExoticComponent<() => React.ReactElement> }[] = [
  { path: "users", label: "section.users", page: lazy(() => import("./pages/Users").then((m) => ({ default: m.UsersPage }))) },
  { path: "roles", label: "section.roles", page: lazy(() => import("./pages/Roles").then((m) => ({ default: m.RolesPage }))) },
  { path: "org", label: "section.org", page: lazy(() => import("./pages/Org").then((m) => ({ default: m.OrgPage }))) },
  { path: "packages", label: "section.packages", page: lazy(() => import("./pages/packages").then((m) => ({ default: m.PackagesPage }))) },
  { path: "audit", label: "section.audit", page: lazy(() => import("./pages/Audit").then((m) => ({ default: m.AuditPage }))) },
  { path: "defaults", label: "section.defaults", page: lazy(() => import("./pages/Defaults").then((m) => ({ default: m.DefaultsPage }))) },
  { path: "tenant", label: "section.tenant", page: lazy(() => import("./pages/Tenant").then((m) => ({ default: m.TenantPage }))) },
  { path: "diagnostics", label: "section.diagnostics", page: lazy(() => import("./pages/Diagnostics").then((m) => ({ default: m.DiagnosticsPage }))) },
];

function Loading() {
  return (
    <div className="space-y-2" aria-busy="true">
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

/**
 * /admin/*: the administration pages, for administrators only. Each section loads on first use. Links are absolute:
 * in splat routes a relative link resolves against the whole current path.
 */
export function AdminRoutes() {
  const { session } = useShell();
  const t = useAdminT();
  if (!session.admin) return <Navigate to="/" replace />;
  return (
    <Page title={t("title")}>
      <nav className="mb-6 flex gap-1 overflow-x-auto border-b" aria-label={t("title")}>
        {SECTIONS.map((s) => (
          <NavLink
            key={s.path}
            to={"/admin/" + s.path}
            className={({ isActive }) => cn("-mb-px border-b-2 px-3 py-2 text-sm whitespace-nowrap", isActive ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {t(s.label)}
          </NavLink>
        ))}
      </nav>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route index element={<Navigate to="users" replace />} />
          {SECTIONS.map((s) => (
            <Route key={s.path} path={s.path + "/*"} element={<s.page />} />
          ))}
          <Route path="*" element={<Navigate to="users" replace />} />
        </Routes>
      </Suspense>
    </Page>
  );
}
