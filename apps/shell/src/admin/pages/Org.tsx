import { useState } from "react";
import { Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, EmptyState, Input, Label } from "@bizsnap/ui/components";
import { useAdminApi } from "../context";
import { useAdminT } from "../i18n";
import { Confirm, LoadError, useAction } from "../parts";
import type { OrgUnit } from "../types";
import { useData } from "../use-data";

/** Units below a parent, and their descendants, depth first. */
function tree(units: OrgUnit[], parent?: string, depth = 0): { unit: OrgUnit; depth: number }[] {
  return units
    .filter((u) => u.parentId === parent || (parent === undefined && u.parentId !== undefined && !units.some((p) => p.id === u.parentId)))
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((u) => [{ unit: u, depth }, ...tree(units, u.id, depth + 1)]);
}

/** The ids of a unit and everything inside it: a unit cannot move into these. */
function inside(units: OrgUnit[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const u of units) if (u.parentId && out.has(u.parentId) && !out.has(u.id)) (out.add(u.id), (grew = true));
  }
  return out;
}

function UnitDialog({ unit, parent, units, onClose, onSaved }: { unit?: OrgUnit; parent?: string; units: OrgUnit[]; onClose(): void; onSaved(): void }) {
  const api = useAdminApi();
  const t = useAdminT();
  const [name, setName] = useState(unit?.name ?? "");
  const [parentId, setParentId] = useState(unit ? (unit.parentId ?? "") : (parent ?? ""));
  const [busy, act] = useAction();
  const blocked = unit ? inside(units, unit.id) : new Set<string>();
  const save = async () => {
    const ok = await act(() => (unit ? api.orgUnits.update(unit.id, { name: name.trim(), parentId: parentId || null }) : api.orgUnits.create({ name: name.trim(), ...(parentId ? { parentId } : {}) })), t("common.saved"));
    if (ok) onSaved();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{unit ? t("common.edit") : t("org.new")}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1">
            <Label htmlFor="o-name">{t("org.name")}</Label>
            <Input id="o-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="o-parent">{t("org.parent")}</Label>
            <select id="o-parent" className="h-9 rounded-md border bg-background px-2 text-sm" value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">{t("org.root")}</option>
              {tree(units)
                .filter(({ unit: u }) => !blocked.has(u.id))
                .map(({ unit: u, depth }) => (
                  <option key={u.id} value={u.id}>
                    {"　".repeat(depth) + u.name}
                  </option>
                ))}
            </select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button onClick={() => void save()} disabled={busy || !name.trim()}>
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Organization units as a tree: add, rename, move, delete. Users are put in units on the users page. */
export function OrgPage() {
  const api = useAdminApi();
  const t = useAdminT();
  const units = useData(() => api.orgUnits.list(), [api]);
  const [editing, setEditing] = useState<{ unit?: OrgUnit; parent?: string } | undefined>();
  const [deleting, setDeleting] = useState<OrgUnit | undefined>();
  const [, act] = useAction();
  if (units.error) return <LoadError error={units.error} onRetry={units.reload} />;
  const list = units.data ?? [];
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => setEditing({})}>{t("org.new")}</Button>
      </div>
      {list.length === 0 && !units.loading ? <EmptyState title={t("org.empty")} /> : null}
      <ul className="divide-y rounded-md border">
        {tree(list).map(({ unit: u, depth }) => (
          <li key={u.id} className="flex items-center justify-between gap-3 px-3 py-2" style={{ paddingLeft: 12 + depth * 20 }}>
            <span className="text-sm">
              {u.name} <span className="text-xs text-muted-foreground">{t("org.members", { n: String(u.members) })}</span>
            </span>
            <span className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => setEditing({ parent: u.id })}>
                {t("org.child")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing({ unit: u })}>
                {t("common.edit")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDeleting(u)}>
                {t("common.delete")}
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {editing ? (
        <UnitDialog
          {...editing}
          units={list}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            units.reload();
          }}
        />
      ) : null}
      <Confirm open={deleting !== undefined} onOpenChange={(o) => !o && setDeleting(undefined)} title={t("common.delete") + " " + (deleting?.name ?? "")} action={t("common.delete")} onConfirm={() => deleting && void act(() => api.orgUnits.remove(deleting.id), t("common.deleted")).then(units.reload)} />
    </div>
  );
}
