import { useEffect, useState } from "react";
import { Badge, Button, DataTable, FilterBar, StatusBadge, type DataColumn } from "@bizsnap/ui/components";
import { useShell } from "../../shell/context";
import { useAdminApi } from "../context";
import { useAdminT } from "../i18n";
import { LoadError, When } from "../parts";
import type { AdminUser } from "../types";

/** Users: search and list. Creating and editing come with the next step. */
export function UsersPage() {
  const api = useAdminApi();
  const t = useAdminT();
  const { locale } = useShell();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<AdminUser[]>([]);
  const [cursor, setCursor] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | undefined>();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(undefined);
    const timer = setTimeout(() => {
      api.users.list({ q: q.trim() || undefined, limit: 50 }).then(
        (page) => {
          if (!live) return;
          setRows(page.items);
          setCursor(page.cursor);
          setLoading(false);
        },
        (e: unknown) => {
          if (!live) return;
          setError(e instanceof Error ? e : new Error(String(e)));
          setLoading(false);
        },
      );
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, q, tick]);

  const more = async () => {
    if (!cursor) return;
    const page = await api.users.list({ q: q.trim() || undefined, limit: 50, cursor });
    setRows((r) => [...r, ...page.items]);
    setCursor(page.cursor);
  };

  const columns: DataColumn<AdminUser>[] = [
    { id: "login", header: t("users.login"), cell: (u) => <span className="font-medium">{u.login}</span>, sortValue: (u) => u.login },
    { id: "name", header: t("users.name"), cell: (u) => u.name, sortValue: (u) => u.name },
    { id: "email", header: t("users.email"), cell: (u) => u.email ?? "", hideBelow: "md" },
    { id: "roles", header: t("users.roles"), cell: (u) => <div className="flex flex-wrap gap-1">{u.roles.map((r) => <Badge key={r} variant="secondary">{r}</Badge>)}</div>, hideBelow: "lg" },
    {
      id: "status",
      header: t("users.status"),
      cell: (u) =>
        u.status === "disabled" ? <StatusBadge tone="neutral">{t("users.disabled")}</StatusBadge> : u.mustChangePassword ? <StatusBadge tone="warning">{t("users.mustChange")}</StatusBadge> : <StatusBadge tone="success">{t("users.active")}</StatusBadge>,
    },
    { id: "lastLogin", header: t("users.lastLogin"), cell: (u) => <When at={u.lastLoginAt} locale={locale} />, sortValue: (u) => u.lastLoginAt ?? "", hideBelow: "lg" },
  ];

  return (
    <div className="space-y-4">
      <FilterBar search={q} onSearchChange={setQ} searchPlaceholder={t("users.search")} />
      <DataTable
        columns={columns}
        rows={rows}
        rowId={(u) => u.id}
        loading={loading}
        error={error ? <LoadError error={error} onRetry={() => setTick((x) => x + 1)} /> : undefined}
        labels={{ empty: t("users.empty") }}
        mobileCard={(u) => (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate font-medium">{u.name}</div>
              <div className="truncate text-xs text-muted-foreground">{u.login}</div>
            </div>
            {u.status === "disabled" ? <StatusBadge>{t("users.disabled")}</StatusBadge> : null}
          </div>
        )}
      />
      {cursor ? (
        <Button variant="outline" size="sm" onClick={() => void more()}>
          {t("more")}
        </Button>
      ) : null}
    </div>
  );
}
