import { useMemo, useState } from "react";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, EmptyState, Input, Label, Textarea } from "@bizsnap/ui/components";
import { ApiError } from "../../api/http";
import { useShell } from "../../shell/context";
import { useAdminApi } from "../context";
import { useAdminT } from "../i18n";
import { CheckList, Confirm, LoadError, toastError, useAction } from "../parts";
import type { PermissionChoice, Role } from "../types";
import { useData } from "../use-data";

function RoleDialog({ role, choices, onClose, onSaved }: { role: Role | "new"; choices: PermissionChoice[]; onClose(): void; onSaved(): void }) {
  const api = useAdminApi();
  const t = useAdminT();
  const { text } = useShell();
  const known = new Set(choices.map((c) => c.permission));
  const start = role === "new" ? [] : role.permissions;
  const [id, setId] = useState(role === "new" ? "" : role.id);
  const [name, setName] = useState(role === "new" ? "" : text(role.name));
  const [description, setDescription] = useState(role === "new" ? "" : text(role.description));
  const [picked, setPicked] = useState(start.filter((p) => known.has(p)));
  const [custom, setCustom] = useState(start.filter((p) => !known.has(p)).join("\n"));
  const [busy, act] = useAction();
  const permissions = [...picked, ...custom.split("\n").map((s) => s.trim()).filter(Boolean)];
  const save = async () => {
    const ok = await act(
      () =>
        role === "new"
          ? api.roles.create({ id: id.trim(), name: name.trim(), ...(description.trim() ? { description: description.trim() } : {}), permissions })
          : api.roles.update(role.id, { revision: role.revision, name: name.trim(), ...(description.trim() ? { description: description.trim() } : {}), ...(role.builtin && role.id === "admin" ? {} : { permissions }) }),
      t("common.saved"),
    );
    if (ok) onSaved();
  };
  const options = choices.map((c) => ({ id: c.permission, label: <span className="font-mono text-xs">{c.permission}</span>, hint: c.description ? text(c.description) : undefined }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{role === "new" ? t("roles.new") : t("roles.edit")}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1">
            <Label htmlFor="r-id">{t("roles.id")}</Label>
            <Input id="r-id" value={id} onChange={(e) => setId(e.target.value)} disabled={role !== "new"} placeholder="crm.manager" />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="r-name">{t("roles.name")}</Label>
            <Input id="r-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="r-desc">{t("roles.description")}</Label>
            <Input id="r-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          {role !== "new" && role.builtin && role.id === "admin" ? null : (
            <>
              <div className="grid gap-1">
                <Label>{t("roles.permissions")}</Label>
                <CheckList options={options} value={picked} onChange={setPicked} />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="r-custom">{t("roles.custom")}</Label>
                <Textarea id="r-custom" className="font-mono text-xs" rows={3} value={custom} onChange={(e) => setCustom(e.target.value)} />
              </div>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button onClick={() => void save()} disabled={busy || !name.trim() || (role === "new" && !id.trim())}>
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Roles: what their users may use, as permission names; the choices come from the installed apps' scopes. */
export function RolesPage() {
  const api = useAdminApi();
  const t = useAdminT();
  const { text } = useShell();
  const roles = useData(() => api.roles.list(), [api]);
  const choices = useData(() => api.roles.permissions(), [api]);
  const [editing, setEditing] = useState<Role | "new" | undefined>();
  const [deleting, setDeleting] = useState<Role | undefined>();
  const [, act] = useAction();
  const sorted = useMemo(() => roles.data ?? [], [roles.data]);
  if (roles.error) return <LoadError error={roles.error} onRetry={roles.reload} />;
  const remove = (r: Role) =>
    api.roles.remove(r.id).then(roles.reload, (e: unknown) => {
      if (e instanceof ApiError && typeof e.detail?.users === "number") toastError(new Error(t("roles.inUse", { n: String(e.detail.users) })));
      else toastError(e);
    });
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => setEditing("new")}>{t("roles.new")}</Button>
      </div>
      {sorted.length === 0 && !roles.loading ? <EmptyState title={t("roles.empty")} /> : null}
      <div className="grid gap-3 md:grid-cols-2">
        {sorted.map((r) => (
          <Card key={r.id} data-testid={"role-" + r.id}>
            <CardHeader className="flex flex-row items-start justify-between gap-3">
              <div>
                <CardTitle className="flex flex-wrap items-center gap-2">
                  {text(r.name)} {r.builtin ? <Badge variant="outline">{t("roles.builtin")}</Badge> : null} {r.source ? <Badge variant="secondary">{t("roles.fromPackage", { pkg: r.source.package })}</Badge> : null}
                </CardTitle>
                <div className="text-xs text-muted-foreground">{r.id}{r.description ? " · " + text(r.description) : ""}</div>
              </div>
              <div className="flex gap-1">
                <Button size="sm" variant="outline" onClick={() => setEditing(r)}>
                  {t("common.edit")}
                </Button>
                {r.builtin ? null : (
                  <Button size="sm" variant="ghost" onClick={() => setDeleting(r)}>
                    {t("common.delete")}
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-1">
              {r.permissions.length === 0 ? <span className="text-xs text-muted-foreground">{t("common.none")}</span> : r.permissions.map((p) => <Badge key={p} variant="outline" className="font-mono">{p}</Badge>)}
            </CardContent>
          </Card>
        ))}
      </div>
      {editing ? (
        <RoleDialog
          role={editing}
          choices={choices.data ?? []}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            roles.reload();
          }}
        />
      ) : null}
      <Confirm open={deleting !== undefined} onOpenChange={(o) => !o && setDeleting(undefined)} title={t("common.delete") + " " + (deleting ? text(deleting.name) : "")} action={t("common.delete")} onConfirm={() => deleting && void act(() => remove(deleting))} />
    </div>
  );
}
