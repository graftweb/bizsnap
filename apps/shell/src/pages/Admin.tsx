import { NavLink, Navigate, Route, Routes } from "react-router";
import { Page } from "../layout/AppLayout";
import { cn } from "../lib/utils";
import { useShell } from "../shell/context";
import type { MessageKey } from "../i18n";

const SECTIONS: { path: string; label: MessageKey }[] = [
  { path: "users", label: "admin.users" },
  { path: "roles", label: "admin.roles" },
  { path: "packages", label: "admin.packages" },
  { path: "audit", label: "admin.audit" },
];

/** The administration pages: users, roles, packages, audit. Their content follows the backend's admin API. */
export function AdminPage() {
  const { t, session } = useShell();
  if (!session.admin) return <Navigate to="/" replace />;
  return (
    <Page title={t("admin.title")}>
      <nav className="mb-6 flex gap-1 overflow-x-auto border-b">
        {SECTIONS.map((s) => (
          <NavLink
            key={s.path}
            to={s.path}
            className={({ isActive }) => cn("border-b-2 px-3 py-2 text-sm whitespace-nowrap", isActive ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {t(s.label)}
          </NavLink>
        ))}
      </nav>
      <Routes>
        <Route index element={<Navigate to="users" replace />} />
        {SECTIONS.map((s) => (
          <Route key={s.path} path={s.path} element={<p className="text-sm text-muted-foreground">{t("admin.soon")}</p>} />
        ))}
      </Routes>
    </Page>
  );
}
