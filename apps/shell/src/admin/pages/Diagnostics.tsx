import { useMemo, useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle, EmptyState, StatusBadge } from "@bizsnap/ui/components";
import { useShell } from "../../shell/context";
import { useAdminApi } from "../context";
import { useAdminT } from "../i18n";
import { LoadError, When } from "../parts";
import { useData } from "../use-data";

interface Deployment {
  id: string;
  version: string;
  status: string;
  createdAt: number;
  error?: { code: string; message: string };
}
interface LogEntry {
  id?: string;
  type: string;
  occurredAt: number;
  level?: string;
  message?: string;
  method?: string;
  path?: string;
  status?: number;
  event?: string;
  error?: string;
  code?: string;
}
interface Totals {
  requests?: number;
  errors?: number;
  clientErrors?: number;
  wallMs?: number;
}

const DAY = 86_400_000;

function logLine(e: LogEntry): string {
  if (e.type === "request") return `${e.method} ${e.path} → ${e.status}${e.code ? " " + e.code : ""}`;
  if (e.type === "event") return `${e.event} → ${e.status}${e.error ? " " + e.error : ""}`;
  return `${e.level ? e.level + ": " : ""}${e.message ?? ""}`;
}

/** An installed app's backend as Rootstock sees it: deployments, usage, the last day's numbers and its log. */
export function DiagnosticsPage() {
  const api = useAdminApi();
  const t = useAdminT();
  const { index, locale, appName } = useShell();
  const apps = useMemo(() => ["bizsnap.platform", ...[...index.apps.values()].filter((a) => a.hasBackend).map((a) => a.appId)], [index]);
  const [app, setApp] = useState("");
  const [tick, setTick] = useState(0);
  const deployments = useData(() => (app ? api.apps.deployments(app) : Promise.resolve(undefined)), [api, app, tick]);
  const usage = useData(() => (app ? api.apps.usage(app) : Promise.resolve(undefined)), [api, app, tick]);
  const metrics = useData(() => (app ? api.apps.metrics(app, { from: Date.now() - DAY, step: "1h" }) : Promise.resolve(undefined)), [api, app, tick]);
  const logs = useData(() => (app ? api.apps.logs(app, { limit: 100 }) : Promise.resolve(undefined)), [api, app, tick]);
  const totals = (metrics.data?.totals ?? {}) as Totals;
  const items = ((deployments.data?.items ?? []) as Deployment[]).slice(0, 10);
  const lines = ((logs.data?.items ?? []) as LogEntry[]).slice().reverse();
  const failed = deployments.error ?? logs.error;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select className="h-9 min-w-64 rounded-md border bg-background px-2 text-sm" value={app} onChange={(e) => setApp(e.target.value)} aria-label={t("diag.app")}>
          <option value="">{t("diag.pick")}</option>
          {apps.map((a) => (
            <option key={a} value={a}>
              {a === "bizsnap.platform" ? a : `${appName(a)} (${a})`}
            </option>
          ))}
        </select>
        {app ? (
          <Button variant="outline" size="sm" onClick={() => setTick((x) => x + 1)}>
            {t("diag.refresh")}
          </Button>
        ) : null}
      </div>
      {!app ? <EmptyState title={t("diag.pick")} /> : null}
      {app && failed ? <LoadError error={failed} onRetry={() => setTick((x) => x + 1)} /> : null}
      {app && !failed ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">{t("diag.requests")}</CardTitle>
              </CardHeader>
              <CardContent className="text-2xl tabular-nums">{totals.requests ?? 0}</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">{t("diag.errors")}</CardTitle>
              </CardHeader>
              <CardContent className="text-2xl tabular-nums">{(totals.errors ?? 0) + (totals.clientErrors ?? 0)}</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">{t("diag.avgMs")}</CardTitle>
              </CardHeader>
              <CardContent className="text-2xl tabular-nums">{totals.requests ? Math.round((totals.wallMs ?? 0) / totals.requests) : 0}</CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>{t("diag.deployments")}</CardTitle>
            </CardHeader>
            <CardContent className="divide-y">
              {items.map((d) => (
                <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                  <span className="font-mono text-xs">{d.id}</span>
                  <span>{d.version}</span>
                  <StatusBadge tone={d.status === "active" ? "success" : d.status === "failed" ? "destructive" : "neutral"}>{d.status}</StatusBadge>
                  <When at={new Date(d.createdAt).toISOString()} locale={locale} />
                  {d.error ? <span className="w-full text-xs text-destructive">{d.error.code}: {d.error.message}</span> : null}
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t("diag.usage")}</CardTitle>
            </CardHeader>
            <CardContent>
              <pre className="max-h-64 overflow-auto rounded bg-muted p-3 text-xs">{JSON.stringify(usage.data ?? {}, null, 2)}</pre>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t("diag.logs")}</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="max-h-96 space-y-0.5 overflow-auto font-mono text-xs">
                {lines.map((e, n) => (
                  <li key={e.id ?? n} className={e.type === "exception" || (e.status ?? 0) >= 500 ? "text-destructive" : undefined}>
                    <span className="text-muted-foreground">{new Date(e.occurredAt).toLocaleTimeString(locale)}</span> {e.type} {logLine(e)}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
