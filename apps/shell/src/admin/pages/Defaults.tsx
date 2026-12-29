import { useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle } from "@bizsnap/ui/components";
import { useShell } from "../../shell/context";
import { useAdminApi } from "../context";
import { useAdminT, type AdminKey } from "../i18n";
import { LoadError, useAction, When } from "../parts";
import { useData } from "../use-data";

/** The keys the Shell keeps in the platform app, and the user's current value of each, as the Shell writes it. */
const KEYS = ["dashboard", "sidebar", "theme"] as const;

/** Default dashboards, sidebars and themes for the tenant or a role, published from the administrator's own. */
export function DefaultsPage() {
  const api = useAdminApi();
  const t = useAdminT();
  const { prefs, locale, text } = useShell();
  const defaults = useData(() => api.defaults.list(), [api]);
  const roles = useData(() => api.roles.list(), [api]);
  const [role, setRole] = useState("");
  const [busy, act] = useAction();
  if (defaults.error) return <LoadError error={defaults.error} onRetry={defaults.reload} />;
  const current = { dashboard: { items: prefs.dashboard ?? [] }, sidebar: { pinned: prefs.pinned, ...(prefs.sidebarCollapsed !== undefined ? { collapsed: prefs.sidebarCollapsed } : {}) }, theme: prefs.theme };
  const roleName = (id?: string) => (id ? text(roles.data?.find((r) => r.id === id)?.name) || id : t("common.everyone"));
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("defaults.intro")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm">{t("defaults.for")}</span>
        <select className="h-9 rounded-md border bg-background px-2 text-sm" value={role} onChange={(e) => setRole(e.target.value)} aria-label={t("defaults.for")}>
          <option value="">{t("common.everyone")}</option>
          {(roles.data ?? []).map((r) => (
            <option key={r.id} value={r.id}>
              {text(r.name)}
            </option>
          ))}
        </select>
      </div>
      {KEYS.map((key) => {
        const rows = (defaults.data ?? []).filter((d) => d.key === key);
        return (
          <Card key={key}>
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <CardTitle>{t(`defaults.key.${key}` as AdminKey)}</CardTitle>
              <Button size="sm" disabled={busy} onClick={() => void act(() => api.defaults.put(key, current[key], role || undefined), t("defaults.published")).then(defaults.reload)}>
                {t("defaults.publishMine")}
              </Button>
            </CardHeader>
            <CardContent className="divide-y">
              {rows.length === 0 ? <p className="text-sm text-muted-foreground">{t("defaults.empty")}</p> : null}
              {rows.map((d) => (
                <div key={d.role ?? ""} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span>
                    {roleName(d.role)} · <When at={d.updatedAt} locale={locale} />
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => void act(() => api.defaults.remove(key, d.role), t("common.deleted")).then(defaults.reload)}>
                    {t("common.delete")}
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
