import { useEffect, useState } from "react";
import { Badge, Button, DataTable, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, FilterBar, Input, Label, StatusBadge, type DataColumn } from "@bizsnap/ui/components";
import { useShell } from "../../shell/context";
import { useAdminApi } from "../context";
import { useAdminT } from "../i18n";
import { CheckList, Confirm, LoadError, useAction, When } from "../parts";
import type { AdminUser, OrgUnit, Role } from "../types";
import { useData } from "../use-data";

interface Draft {
  login: string;
  name: string;
  email: string;
  password: string;
  roles: string[];
  orgUnits: string[];
}

const empty: Draft = { login: "", name: "", email: "", password: "", roles: ["member"], orgUnits: [] };

function UserDialog({ user, roles, units, onClose, onSaved }: { user: AdminUser | "new"; roles: Role[]; units: OrgUnit[]; onClose(): void; onSaved(): void }) {
  const api = useAdminApi();
  const t = useAdminT();
  const { text } = useShell();
  const [d, setD] = useState<Draft>(user === "new" ? empty : { login: user.login, name: user.name, email: user.email ?? "", password: "", roles: user.roles, orgUnits: user.orgUnits });
  const [busy, act] = useAction();
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement>) => setD((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    const ok = await act(
      () =>
        user === "new"
          ? api.users.create({ login: d.login.trim(), name: d.name.trim(), password: d.password, roles: d.roles, orgUnits: d.orgUnits, ...(d.email.trim() ? { email: d.email.trim() } : {}) })
          : api.users.update(user.id, { revision: user.revision, name: d.name.trim(), email: d.email.trim() || null, roles: d.roles, orgUnits: d.orgUnits }),
      t("common.saved"),
    );
    if (ok) onSaved();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{user === "new" ? t("users.new") : t("users.edit")}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1">
            <Label htmlFor="u-login">{t("users.login")}</Label>
            <Input id="u-login" value={d.login} onChange={set("login")} disabled={user !== "new"} autoComplete="off" />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="u-name">{t("users.name")}</Label>
            <Input id="u-name" value={d.name} onChange={set("name")} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="u-email">{t("users.email")}</Label>
            <Input id="u-email" type="email" value={d.email} onChange={set("email")} />
          </div>
          {user === "new" ? (
            <div className="grid gap-1">
              <Label htmlFor="u-password">{t("users.password")}</Label>
              <Input id="u-password" type="password" value={d.password} onChange={set("password")} autoComplete="new-password" />
              <span className="text-xs text-muted-foreground">{t("users.passwordHint")}</span>
            </div>
          ) : null}
          <div className="grid gap-1">
            <Label>{t("users.roles")}</Label>
            <CheckList options={roles.map((r) => ({ id: r.id, label: text(r.name), hint: r.id }))} value={d.roles} onChange={(roles) => setD((x) => ({ ...x, roles }))} />
          </div>
          {units.length ? (
            <div className="grid gap-1">
              <Label>{t("users.orgUnits")}</Label>
              <CheckList options={units.map((u) => ({ id: u.id, label: u.name }))} value={d.orgUnits} onChange={(orgUnits) => setD((x) => ({ ...x, orgUnits }))} />
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button onClick={() => void save()} disabled={busy || !d.name.trim() || (user === "new" && (!d.login.trim() || d.password.length < 10))}>
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PasswordDialog({ user, onClose }: { user: AdminUser; onClose(): void }) {
  const api = useAdminApi();
  const t = useAdminT();
  const [password, setPassword] = useState("");
  const [busy, act] = useAction();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t("users.resetPassword")}: {user.name}
          </DialogTitle>
        </DialogHeader>
        <div className="grid gap-1">
          <Label htmlFor="u-reset">{t("users.password")}</Label>
          <Input id="u-reset" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          <span className="text-xs text-muted-foreground">{t("users.passwordHint")}</span>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button disabled={busy || password.length < 10} onClick={() => void act(() => api.users.resetPassword(user.id, password), t("users.resetDone")).then((ok) => ok && onClose())}>
            {t("users.resetPassword")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Users: search, create, edit (roles, org units), disable, reset passwords, delete. */
export function UsersPage() {
  const api = useAdminApi();
  const t = useAdminT();
  const { locale, session } = useShell();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<AdminUser[]>([]);
  const [cursor, setCursor] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | undefined>();
  const [tick, setTick] = useState(0);
  const [editing, setEditing] = useState<AdminUser | "new" | undefined>();
  const [resetting, setResetting] = useState<AdminUser | undefined>();
  const [deleting, setDeleting] = useState<AdminUser | undefined>();
  const [, act] = useAction();
  const roles = useData(() => api.roles.list(), [api]);
  const units = useData(() => api.orgUnits.list(), [api]);
  const reload = () => setTick((x) => x + 1);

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
    { id: "email", header: t("users.email"), cell: (u) => u.email ?? <span className="text-muted-foreground">—</span>, hideBelow: "md" },
    { id: "roles", header: t("users.roles"), cell: (u) => <div className="flex flex-wrap gap-1">{u.roles.map((r) => <Badge key={r} variant="secondary">{r}</Badge>)}</div>, hideBelow: "lg" },
    {
      id: "status",
      header: t("users.status"),
      cell: (u) =>
        u.status === "disabled" ? <StatusBadge tone="neutral">{t("users.disabled")}</StatusBadge> : u.mustChangePassword ? <StatusBadge tone="warning">{t("users.mustChange")}</StatusBadge> : <StatusBadge tone="success">{t("users.active")}</StatusBadge>,
    },
    { id: "lastLogin", header: t("users.lastLogin"), cell: (u) => <When at={u.lastLoginAt} locale={locale} />, sortValue: (u) => u.lastLoginAt ?? "", hideBelow: "lg" },
    {
      id: "actions",
      header: <span className="sr-only">{t("common.actions")}</span>,
      align: "end",
      cell: (u) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" aria-label={t("common.actions")} onClick={(e) => e.stopPropagation()}>
              ⋯
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem onSelect={() => setEditing(u)}>{t("common.edit")}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setResetting(u)}>{t("users.resetPassword")}</DropdownMenuItem>
            {u.id !== session.user.id ? (
              <DropdownMenuItem onSelect={() => void act(() => api.users.update(u.id, { revision: u.revision, status: u.status === "active" ? "disabled" : "active" }), t("common.saved")).then(reload)}>
                {u.status === "active" ? t("users.disable") : t("users.enable")}
              </DropdownMenuItem>
            ) : null}
            {u.id !== session.user.id ? (
              <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(u)}>
                {t("common.delete")}
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <FilterBar search={q} onSearchChange={setQ} searchPlaceholder={t("users.search")} actions={<Button onClick={() => setEditing("new")}>{t("users.new")}</Button>} />
      <DataTable
        columns={columns}
        rows={rows}
        rowId={(u) => u.id}
        loading={loading}
        onRowClick={(u) => setEditing(u)}
        error={error ? <LoadError error={error} onRetry={reload} /> : undefined}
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
      {editing ? (
        <UserDialog
          user={editing}
          roles={roles.data ?? []}
          units={units.data ?? []}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            reload();
          }}
        />
      ) : null}
      {resetting ? <PasswordDialog user={resetting} onClose={() => setResetting(undefined)} /> : null}
      <Confirm
        open={deleting !== undefined}
        onOpenChange={(o) => !o && setDeleting(undefined)}
        title={t("users.deleteTitle", { name: deleting?.name ?? "" })}
        body={t("users.deleteBody")}
        action={t("common.delete")}
        onConfirm={() => deleting && void act(() => api.users.remove(deleting.id), t("common.deleted")).then(reload)}
      />
    </div>
  );
}
