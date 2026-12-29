import { useMemo, useState, useSyncExternalStore } from "react";
import { platformTiming, type TimingStore } from "../../graft/timing";
import { Button, Card, CardContent, CardHeader, CardTitle, EmptyState, StatusBadge, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@bizsnap/ui/components";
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

interface Resource {
  type: string;
  bytes?: number;
  quota?: number;
  objects?: number;
  backlog?: number;
  oldestAgeMs?: number;
  alerting?: boolean;
}

const DAY = 86_400_000;

function bytes(n: number | undefined): string {
  if (n === undefined) return "—";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return (i === 0 ? String(n) : n.toFixed(n < 10 ? 1 : 0)) + " " + units[i];
}

function logLine(e: LogEntry): string {
  if (e.type === "request") return `${e.method} ${e.path} → ${e.status}${e.code ? " " + e.code : ""}`;
  if (e.type === "event") return `${e.event} → ${e.status}${e.error ? " " + e.error : ""}`;
  return `${e.level ? e.level + ": " : ""}${e.message ?? ""}`;
}

const ms = (n: number | undefined) => (n === undefined ? "—" : String(Math.round(n)));

/** The app's backend calls from this browser, and where their time went (the gateway's Server-Timing). */
function RecentCalls({ timing, app, locale }: { timing: TimingStore; app: string; locale: string }) {
  const t = useAdminT();
  useSyncExternalStore(timing.subscribe, timing.version, timing.version);
  const calls = timing.of(app);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("diag.timing")}</CardTitle>
        <p className="text-sm text-muted-foreground">{t("diag.timingHint")}</p>
      </CardHeader>
      <CardContent>
        {calls.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("diag.noTiming")}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("diag.request")}</TableHead>
                <TableHead className="text-right">{t("diag.gateway")}</TableHead>
                <TableHead className="text-right">{t("diag.appMs")}</TableHead>
                <TableHead className="text-right">{t("diag.platform")}</TableHead>
                <TableHead>{t("diag.calls")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {calls.map((c, n) => {
                const p = platformTiming(c.entries);
                return (
                  <TableRow key={c.at + ":" + n}>
                    <TableCell className="font-mono text-xs">
                      <span className="text-muted-foreground">{new Date(c.at).toLocaleTimeString(locale)}</span> {c.method} {c.path} → <span className={c.status >= 500 ? "text-destructive" : undefined}>{c.status}</span>
                      {c.caller !== c.target ? <span className="text-muted-foreground"> ({c.caller})</span> : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{ms(p.gateway)}</TableCell>
                    <TableCell className="text-right tabular-nums">{ms(p.app)}</TableCell>
                    <TableCell className="text-right tabular-nums">{ms(p.platform)}</TableCell>
                    <TableCell className="font-mono text-xs">
                      {Object.entries(p.calls)
                        .map(([kind, x]) => `${kind} ${ms(x.dur)} ms × ${x.count}`)
                        .join(" · ") || "—"}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

/** An installed app's backend as Rootstock sees it: deployments, usage, the last day's numbers and its log. */
export function DiagnosticsPage() {
  const api = useAdminApi();
  const t = useAdminT();
  const { index, locale, appName, timing } = useShell();
  const apps = useMemo(() => ["bizsnap.platform", ...[...index.apps.values()].filter((a) => a.hasBackend).map((a) => a.appId)], [index]);
  const [app, setApp] = useState("");
  const [tick, setTick] = useState(0);
  const deployments = useData(() => (app ? api.apps.deployments(app) : Promise.resolve(undefined)), [api, app, tick]);
  const usage = useData(() => (app ? api.apps.usage(app) : Promise.resolve(undefined)), [api, app, tick]);
  const metrics = useData(() => (app ? api.apps.metrics(app, { from: Date.now() - DAY, step: "1h" }) : Promise.resolve(undefined)), [api, app, tick]);
  const logs = useData(() => (app ? api.apps.logs(app, { limit: 100 }) : Promise.resolve(undefined)), [api, app, tick]);
  const totals = (metrics.data?.totals ?? {}) as Totals;
  const items = ((deployments.data?.items ?? []) as Deployment[]).slice(0, 10);
  const resources = Object.entries(((usage.data as { resources?: Record<string, Resource> } | undefined)?.resources ?? {}) as Record<string, Resource>);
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
              {resources.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("diag.noResources")}</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("diag.resource")}</TableHead>
                      <TableHead>{t("diag.type")}</TableHead>
                      <TableHead className="text-right">{t("diag.used")}</TableHead>
                      <TableHead className="text-right">{t("diag.objects")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {resources.map(([binding, r]) => (
                      <TableRow key={binding}>
                        <TableCell className="font-mono text-xs">{binding}</TableCell>
                        <TableCell>{r.type}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {r.type === "queue" ? (
                            <span className={r.alerting ? "text-destructive" : undefined}>{t("diag.backlog", { n: String(r.backlog ?? 0) })}</span>
                          ) : (
                            <>
                              {bytes(r.bytes)}
                              {r.quota ? <span className="text-muted-foreground"> / {bytes(r.quota)} ({Math.round(((r.bytes ?? 0) / r.quota) * 100)}%)</span> : null}
                            </>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{r.objects ?? "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
          <RecentCalls timing={timing} app={app} locale={locale} />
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
