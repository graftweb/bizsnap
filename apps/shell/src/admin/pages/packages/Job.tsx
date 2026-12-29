import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { Button, Card, CardContent, CardHeader, CardTitle, cn } from "@bizsnap/ui/components";
import { useShell } from "../../../shell/context";
import { useAdminApi } from "../../context";
import { useAdminT, type AdminKey } from "../../i18n";
import { LoadError, When } from "../../parts";
import type { InstallJob, PackageDetail } from "../../types";
import { JobBadge, packagePath } from "./parts";

const MARK: Record<InstallJob["steps"][number]["status"], string> = { pending: "○", running: "◐", done: "●", failed: "✕", skipped: "–" };

/** A job's steps, refreshed every second while it runs. */
export function JobPage() {
  const { id, job: jobId } = useParams() as { id: string; job: string };
  const api = useAdminApi();
  const t = useAdminT();
  const { text, locale } = useShell();
  const [job, setJob] = useState<InstallJob | undefined>();
  const [pkg, setPkg] = useState<PackageDetail | undefined>();
  const [error, setError] = useState<Error | undefined>();

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const j = await api.jobs.get(jobId);
        if (!live) return;
        setJob(j);
        if (j.status === "running") timer = setTimeout(() => void poll(), 1000);
        else setPkg(await api.packages.get(id).catch(() => undefined));
      } catch (e) {
        if (live) setError(e instanceof Error ? e : new Error(String(e)));
      }
    };
    void poll();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [api, id, jobId]);

  if (error) return <LoadError error={error} />;
  if (!job) return null;
  const route = job.status === "succeeded" && job.kind !== "uninstall" ? pkg?.manifest.routes?.[0]?.path : undefined;
  return (
    <Card data-testid="install-job" data-status={job.status}>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <CardTitle>{t("job.title", { kind: t(`job.kind.${job.kind}` as AdminKey), name: pkg ? text(pkg.name) : job.package, version: job.version })}</CardTitle>
        <JobBadge status={job.status} />
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="text-sm text-muted-foreground">{t("job.started")} <When at={job.startedAt} locale={locale} /></div>
        <ol className="space-y-2">
          {job.steps.map((s, n) => (
            <li key={n} className={cn("flex gap-3 text-sm", s.status === "failed" && "text-destructive", s.status === "pending" && "text-muted-foreground")}>
              <span aria-hidden className="w-4 text-center">{MARK[s.status]}</span>
              <div>
                <div>{t(`job.step.${s.name}` as AdminKey, { app: s.appId ?? "" })}</div>
                {s.error ? <div className="text-xs">{s.error.code}: {s.error.message}</div> : null}
              </div>
            </li>
          ))}
        </ol>
        <div className="flex gap-2">
          <Button variant="outline" asChild>
            <Link to={packagePath(id)}>{t("pkg.back")}</Link>
          </Button>
          {route ? (
            <Button asChild>
              <Link to={route}>{t("job.open")}</Link>
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
