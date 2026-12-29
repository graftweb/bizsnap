import { useEffect, useState } from "react";
import { Button, DataTable, Input, Label, Tabs, TabsList, TabsTrigger, type DataColumn } from "@bizsnap/ui/components";
import { useShell } from "../../shell/context";
import { useAdminApi } from "../context";
import { useAdminT } from "../i18n";
import { LoadError, When } from "../parts";
import type { AuditQuery, AuditRecord, AuditSource } from "../types";

/** The audit logs: the host's own actions, Rootstock's platform audit and the apps' business audit. */
export function AuditPage() {
  const api = useAdminApi();
  const t = useAdminT();
  const { locale, text } = useShell();
  const who = (r: AuditRecord) => (r.actor.name ? text(r.actor.name) : (r.actor.id ?? r.actor.type));
  const [source, setSource] = useState<AuditSource>("host");
  const [filters, setFilters] = useState<{ action: string; app: string; actor: string; from: string; to: string }>({ action: "", app: "", actor: "", from: "", to: "" });
  const [applied, setApplied] = useState(filters);
  const [rows, setRows] = useState<AuditRecord[]>([]);
  const [cursor, setCursor] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | undefined>();
  const [tick, setTick] = useState(0);

  const query = (more?: string): AuditQuery => ({
    source,
    limit: 50,
    ...(applied.action ? { action: applied.action } : {}),
    ...(applied.app ? { app: applied.app } : {}),
    ...(applied.actor ? { actor: applied.actor } : {}),
    ...(applied.from ? { from: new Date(applied.from).toISOString() } : {}),
    ...(applied.to ? { to: new Date(applied.to).toISOString() } : {}),
    ...(more ? { cursor: more } : {}),
  });

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(undefined);
    api.audit(query()).then(
      (p) => {
        if (!live) return;
        setRows(p.items);
        setCursor(p.cursor);
        setLoading(false);
      },
      (e: unknown) => {
        if (!live) return;
        setError(e instanceof Error ? e : new Error(String(e)));
        setRows([]);
        setLoading(false);
      },
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, source, applied, tick]);

  const columns: DataColumn<AuditRecord>[] = [
    { id: "at", header: t("audit.at"), cell: (r) => <When at={r.at} locale={locale} />, width: "11rem" },
    { id: "action", header: t("audit.action"), cell: (r) => <span className="font-mono text-xs">{r.action}</span> },
    { id: "actor", header: t("audit.actor"), cell: who },
    { id: "app", header: t("audit.app"), cell: (r) => <span className="text-xs">{[r.appId, ...(r.chain ?? []).filter((c) => c !== r.appId)].filter(Boolean).join(" ← ")}</span>, hideBelow: "md" },
    { id: "target", header: t("audit.target"), cell: (r) => (r.target ? r.target.label ?? `${r.target.type} ${r.target.id}` : ""), hideBelow: "lg" },
  ];
  const field = (k: keyof typeof filters, label: string, type = "text") => (
    <div className="grid gap-1">
      <Label htmlFor={"a-" + k} className="text-xs">
        {label}
      </Label>
      <Input id={"a-" + k} type={type} className="h-8 w-40" value={filters[k]} onChange={(e) => setFilters((f) => ({ ...f, [k]: e.target.value }))} />
    </div>
  );
  return (
    <div className="space-y-4">
      <Tabs value={source} onValueChange={(v) => setSource(v as AuditSource)}>
        <TabsList>
          <TabsTrigger value="host">{t("audit.host")}</TabsTrigger>
          <TabsTrigger value="business">{t("audit.business")}</TabsTrigger>
          <TabsTrigger value="platform">{t("audit.platform")}</TabsTrigger>
        </TabsList>
      </Tabs>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setApplied(filters);
        }}
      >
        {field("action", t("audit.action"))}
        {source !== "platform" ? field("actor", t("audit.actor")) : null}
        {field("app", t("audit.app"))}
        {source !== "platform" ? field("from", t("audit.from"), "datetime-local") : null}
        {source !== "platform" ? field("to", t("audit.to"), "datetime-local") : null}
        <Button type="submit" size="sm">
          {t("search")}
        </Button>
      </form>
      <DataTable
        columns={columns}
        rows={rows}
        rowId={(r) => r.source + r.id}
        loading={loading}
        error={error ? <LoadError error={error} onRetry={() => setTick((x) => x + 1)} /> : undefined}
        labels={{ empty: t("audit.empty") }}
        mobileCard={(r) => (
          <div>
            <div className="font-mono text-xs">{r.action}</div>
            <div className="text-xs text-muted-foreground">
              {who(r)} · <When at={r.at} locale={locale} />
            </div>
          </div>
        )}
      />
      {cursor ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            void api.audit(query(cursor)).then((p) => {
              setRows((r) => [...r, ...p.items]);
              setCursor(p.cursor);
            })
          }
        >
          {t("more")}
        </Button>
      ) : null}
    </div>
  );
}
