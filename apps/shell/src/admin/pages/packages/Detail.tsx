import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Label,
} from "@bizsnap/ui/components";
import { useShell } from "../../../shell/context";
import { useAdminApi } from "../../context";
import { useAdminT, type AdminKey } from "../../i18n";
import { LoadError, When } from "../../parts";
import { useData } from "../../use-data";
import { compareVersions, InstallBadge, JobBadge, jobPath, packagePath } from "./parts";

export function PackageDetailPage() {
  const id = useParams().id!;
  const api = useAdminApi();
  const t = useAdminT();
  const { text, locale } = useShell();
  const navigate = useNavigate();
  const pkg = useData(() => api.packages.get(id), [api, id]);
  const delegated = useData(() => (pkg.data?.installed ? api.packages.delegated(id) : Promise.resolve([])), [api, id, pkg.data?.installed?.version]);
  const jobs = useData(() => api.jobs.list({ package: id, limit: 10 }), [api, id]);
  const [trusted, setTrusted] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [rollbackTo, setRollbackTo] = useState<string>();
  const [purge, setPurge] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => setTrusted(new Set((delegated.data ?? []).filter((d) => d.preTrusted).map((d) => `${d.appId} ${d.permission}`))), [delegated.data]);

  if (pkg.error) return <LoadError error={pkg.error} onRetry={pkg.reload} />;
  if (!pkg.data) return null;
  const p = pkg.data;
  const installed = p.installed?.version;

  const start = async (run: () => Promise<{ id: string }>) => {
    setBusy(true);
    try {
      const job = await run();
      navigate(jobPath(id, job.id));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const saveTrusted = async () => {
    try {
      await api.packages.setDelegated(id, [...trusted]);
      toast.success(t("pkg.saved"));
      delegated.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {p.iconUrl ? <img src={p.iconUrl} alt="" className="size-10 rounded-lg" /> : null}
          <div>
            <h2 className="text-lg font-semibold">{text(p.name)}</h2>
            <div className="text-sm text-muted-foreground">
              {p.id}
              {installed ? <> · {installed}</> : null}
            </div>
          </div>
          {p.installed ? <InstallBadge status={p.installed.status} /> : <Badge variant="outline">{t("pkg.notInstalled")}</Badge>}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild>
            <Link to="/admin/packages">{t("pkg.back")}</Link>
          </Button>
          {p.installed ? (
            <Button variant="destructive" onClick={() => setConfirm(true)} disabled={busy}>
              {t("pkg.uninstall")}
            </Button>
          ) : null}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("pkg.versions")}</CardTitle>
        </CardHeader>
        <CardContent className="divide-y">
          {p.versions.map((v) => {
            const cmp = installed ? compareVersions(v, installed) : 1;
            return (
              <div key={v} className="flex items-center justify-between gap-3 py-2">
                <span className="font-mono text-sm">{v}</span>
                {cmp === 0 ? (
                  <Badge variant="secondary">{t("pkg.current")}</Badge>
                ) : cmp > 0 ? (
                  <Button size="sm" onClick={() => navigate(`${packagePath(id)}/install?version=${encodeURIComponent(v)}`)} disabled={busy}>
                    {installed ? t("pkg.upgrade") : t("pkg.install")}
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => setRollbackTo(v)} disabled={busy}>
                    {t("pkg.rollback")}
                  </Button>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      {p.installed ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("pkg.preTrusted")}</CardTitle>
            <CardDescription>{t("pkg.preTrustedHint")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {(delegated.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("pkg.preTrustedNone")}</p>
            ) : (
              <>
                {(delegated.data ?? []).map((d) => {
                  const key = `${d.appId} ${d.permission}`;
                  return (
                    <Label key={key} className="flex items-center gap-2 font-normal">
                      <Checkbox
                        checked={trusted.has(key)}
                        onCheckedChange={(on) =>
                          setTrusted((s) => {
                            const n = new Set(s);
                            if (on === true) n.add(key);
                            else n.delete(key);
                            return n;
                          })
                        }
                      />
                      <span className="font-mono text-xs">{d.permission}</span>
                      <span className="text-xs text-muted-foreground">{d.appId}</span>
                    </Label>
                  );
                })}
                <Button size="sm" onClick={() => void saveTrusted()}>
                  {t("pkg.save")}
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("pkg.jobs")}</CardTitle>
        </CardHeader>
        <CardContent className="divide-y">
          {(jobs.data?.items ?? []).length === 0 ? <EmptyState size="compact" title="—" /> : null}
          {(jobs.data?.items ?? []).map((j) => (
            <Link key={j.id} to={jobPath(id, j.id)} className="flex items-center justify-between gap-3 py-2 text-sm hover:bg-muted/50">
              <span>
                {t(`job.kind.${j.kind}` as AdminKey)} {j.version}
                {j.from && j.from !== j.version ? <span className="text-muted-foreground"> ← {j.from}</span> : null}
              </span>
              <span className="flex items-center gap-3">
                <When at={j.startedAt} locale={locale} />
                <JobBadge status={j.status} />
              </span>
            </Link>
          ))}
        </CardContent>
      </Card>

      <Dialog open={rollbackTo !== undefined} onOpenChange={(open) => !open && setRollbackTo(undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("pkg.rollbackTitle", { name: text(p.name), version: rollbackTo ?? "" })}</DialogTitle>
            <DialogDescription>{t("pkg.rollbackBody", { from: installed ?? "" })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRollbackTo(undefined)}>
              {t("cancel")}
            </Button>
            <Button
              onClick={() => {
                const v = rollbackTo!;
                setRollbackTo(undefined);
                void start(() => api.packages.rollback(id, v));
              }}
            >
              {t("pkg.rollback")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("pkg.uninstallTitle", { name: text(p.name) })}</DialogTitle>
            <DialogDescription>{t("pkg.uninstallBody")}</DialogDescription>
          </DialogHeader>
          <Label className="flex items-center gap-2 font-normal">
            <Checkbox checked={purge} onCheckedChange={(on) => setPurge(on === true)} />
            {t("pkg.purge")}
          </Label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(false)}>
              {t("cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirm(false);
                void start(() => api.packages.uninstall(id, purge));
              }}
            >
              {t("pkg.uninstall")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
