import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, Input, Label, StatusBadge } from "@bizsnap/ui/components";
import { ApiError } from "../../../api/http";
import { useShell } from "../../../shell/context";
import { useAdminApi } from "../../context";
import { useAdminT, type AdminKey } from "../../i18n";
import { LoadError } from "../../parts";
import type { InstallPlan, InstallRequest } from "../../types";
import { jobPath, packagePath, qualified } from "./parts";

const MIB = 1024 * 1024;

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="space-y-2">{children}</CardContent>
    </Card>
  );
}

function Perm({ appId, permission, isNew }: { appId: string; permission: string; isNew?: boolean }) {
  const t = useAdminT();
  // A readFrom binding: the whole database of another app, read-only.
  const sqlRead = /^infra:sql:([^/]+)\/([^#]+)#r$/.exec(permission);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="font-mono text-xs">{permission}</span>
      <span className="text-xs text-muted-foreground">{appId}</span>
      {sqlRead ? <span className="text-xs text-muted-foreground">{t("plan.readsSql", { app: sqlRead[1]!, binding: sqlRead[2]! })}</span> : null}
      {isNew ? <Badge variant="secondary">{t("plan.new")}</Badge> : null}
    </span>
  );
}

const toggle = (s: Set<string>, key: string, on: boolean) => {
  const n = new Set(s);
  if (on) n.add(key);
  else n.delete(key);
  return n;
};

/** The plan of installing or upgrading to a version, with the decisions it needs, then the install. */
export function InstallPage() {
  const id = useParams().id!;
  const version = useSearchParams()[0].get("version") ?? "";
  const given = (useLocation().state as { plan?: InstallPlan } | null)?.plan;
  const api = useAdminApi();
  const t = useAdminT();
  const { text } = useShell();
  const navigate = useNavigate();
  const [plan, setPlan] = useState<InstallPlan | undefined>(given?.package.version === version ? given : undefined);
  const [error, setError] = useState<Error | undefined>();
  const [approve, setApprove] = useState<Set<string>>(new Set());
  const [trust, setTrust] = useState<Set<string>>(new Set());
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [quotas, setQuotas] = useState<Record<string, string>>({});
  const [roles, setRoles] = useState<Set<string> | undefined>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (plan) return;
    api.packages.plan(id, version).then(setPlan, (e: unknown) => setError(e instanceof Error ? e : new Error(String(e))));
  }, [api, id, version, plan]);
  // The decisions start as they are: an upgrade keeps the approvals and the trust in effect unless unticked.
  useEffect(() => {
    if (!plan || roles !== undefined) return;
    setRoles(new Set(plan.from ? [] : plan.roles.map((r) => r.id)));
    setApprove(new Set(plan.needsApproval.filter((p) => p.approved).map(qualified)));
    setTrust(new Set(plan.delegated.filter((d) => d.preTrusted).map(qualified)));
  }, [plan, roles]);

  const missingSecrets = useMemo(() => (plan?.secrets ?? []).filter((s) => s.required && !s.set && !secrets[qualified({ appId: s.appId, permission: s.name })]?.trim()), [plan, secrets]);

  if (error) return <LoadError error={error} />;
  if (!plan) return null;

  const submit = async () => {
    const req: InstallRequest = { version, approve: [...approve], preTrusted: [...trust], createRoles: [...(roles ?? [])] };
    for (const s of plan.secrets) {
      const v = secrets[qualified({ appId: s.appId, permission: s.name })]?.trim();
      if (v) ((req.secrets ??= {})[s.appId] ??= {})[s.name] = v;
    }
    for (const r of plan.resources) {
      const mb = Number(quotas[qualified({ appId: r.appId, permission: r.binding })]);
      if (mb > 0) ((req.quotas ??= {})[r.appId] ??= {})[r.binding] = Math.round(mb * MIB);
    }
    setBusy(true);
    try {
      const job = await api.packages.install(id, req);
      navigate(jobPath(id, job.id));
    } catch (e) {
      const blocking = e instanceof ApiError ? ((e.detail?.blocking ?? e.detail?.secrets) as string[] | undefined) : undefined;
      toast.error(e instanceof Error ? e.message : String(e), blocking ? { description: blocking.join("\n") } : undefined);
    } finally {
      setBusy(false);
    }
  };

  const name = text(plan.package.name);
  const blocked = plan.blocking.length > 0;
  const delegatedOk = (d: InstallPlan["delegated"][number]) => d.preTrustable || approve.has(qualified(d));
  return (
    <div className="space-y-4" data-testid="install-plan">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">{plan.from === version ? t("plan.reinstallTitle", { name, version }) : plan.from ? t("plan.upgradeTitle", { name, from: plan.from, version }) : t("plan.title", { name, version })}</h2>
        <Button variant="outline" asChild>
          <Link to={packagePath(id)}>
            {t("pkg.back")}
          </Link>
        </Button>
      </div>

      {blocked ? (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <div className="mb-1 font-medium">{t("plan.blocking")}</div>
          <ul className="list-disc pl-5">
            {plan.blocking.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {plan.issues.length ? (
        <Section title={t("plan.issues")}>
          <ul className="space-y-1 text-sm">
            {plan.issues.map((i, n) => (
              <li key={n}>
                <StatusBadge tone={i.severity === "error" ? "destructive" : "warning"}>{i.severity}</StatusBadge> <span className="font-mono text-xs">{i.path}</span> {i.message}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title={t("plan.apps")}>
        {plan.apps.map((a) => (
          <div key={a.appId} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-mono">{a.appId}</span>
            <Badge variant={a.change === "same" ? "outline" : "secondary"}>{t(`plan.change.${a.change}` as AdminKey)}</Badge>
            {a.frontEnd ? <Badge variant="outline">{t("plan.frontEnd")}</Badge> : null}
            {a.backEnd ? <Badge variant="outline">{t("plan.backEnd")}</Badge> : null}
          </div>
        ))}
        {plan.routes.map((r) => (
          <div key={r.path} className="text-sm">
            {t("plan.routes")}: <span className="font-mono">{r.path}</span> → {r.app} {r.conflict ? <StatusBadge tone="destructive">{t("plan.conflict", { pkg: r.conflict })}</StatusBadge> : null}
          </div>
        ))}
      </Section>

      <Section title={t("plan.appPermissions")}>
        {plan.appPermissions.length === 0 ? <p className="text-sm text-muted-foreground">{t("plan.appPermissionsNone")}</p> : null}
        {plan.appPermissions.map((p) => (
          <div key={qualified(p)}>
            <Perm appId={p.appId} permission={p.permission} isNew={p.new} />
          </div>
        ))}
      </Section>

      {plan.needsApproval.length ? (
        <Section title={t("plan.needsApproval")} description={t("plan.needsApprovalHint")}>
          {plan.needsApproval.map((p) => (
            <Label key={qualified(p) + p.kind} className="flex items-center gap-2 font-normal">
              <Checkbox checked={approve.has(qualified(p))} onCheckedChange={(on) => setApprove((s) => toggle(s, qualified(p), on === true))} />
              <Perm appId={p.appId} permission={p.permission} isNew={p.new} />
            </Label>
          ))}
        </Section>
      ) : null}

      {plan.delegated.length ? (
        <Section title={t("plan.delegated")} description={t("plan.delegatedHint")}>
          {plan.delegated.map((d) => (
            <div key={qualified(d)} className="flex flex-wrap items-start justify-between gap-3 border-b py-2 last:border-0">
              <div className="space-y-1">
                <Perm appId={d.appId} permission={d.permission} isNew={d.new} />
                {d.reason ? <div className="text-xs text-muted-foreground">{text(d.reason)}</div> : null}
              </div>
              <Label className="flex items-center gap-2 font-normal">
                <Checkbox disabled={!delegatedOk(d)} checked={trust.has(qualified(d))} onCheckedChange={(on) => setTrust((s) => toggle(s, qualified(d), on === true))} />
                {t("plan.preTrust")}
              </Label>
            </div>
          ))}
        </Section>
      ) : null}

      {plan.secrets.length ? (
        <Section title={t("plan.secrets")}>
          {plan.secrets.map((s) => {
            const key = qualified({ appId: s.appId, permission: s.name });
            return (
              <div key={key} className="grid gap-1">
                <Label htmlFor={"secret-" + key}>
                  <span className="font-mono">{s.name}</span> <span className="text-xs text-muted-foreground">{s.appId}</span> {s.required && !s.set ? <Badge variant="secondary">{t("plan.required")}</Badge> : null}
                </Label>
                <Input id={"secret-" + key} type="password" autoComplete="off" placeholder={s.set ? t("plan.secretSet") : s.reason ?? ""} value={secrets[key] ?? ""} onChange={(e) => setSecrets((x) => ({ ...x, [key]: e.target.value }))} />
              </div>
            );
          })}
        </Section>
      ) : null}

      {plan.resources.length ? (
        <Section title={t("plan.resources")} description={t("plan.resourcesHint")}>
          {plan.resources.map((r) => {
            const key = qualified({ appId: r.appId, permission: r.binding });
            return (
              <div key={key} className="flex flex-wrap items-center gap-3">
                <span className="min-w-48 text-sm">
                  <span className="font-mono">{r.binding}</span> <span className="text-xs text-muted-foreground">{r.type} · {r.appId}</span>
                </span>
                <Input className="w-32" type="number" min={1} aria-label={t("plan.quotaMb")} placeholder={t("plan.quotaMb")} value={quotas[key] ?? ""} onChange={(e) => setQuotas((x) => ({ ...x, [key]: e.target.value }))} />
              </div>
            );
          })}
        </Section>
      ) : null}

      {plan.roles.length ? (
        <Section title={t("plan.roles")}>
          {plan.roles.map((r) => (
            <Label key={r.id} className="flex items-center gap-2 font-normal">
              <Checkbox checked={roles?.has(r.id) ?? false} onCheckedChange={(on) => setRoles((s) => toggle(s ?? new Set(), r.id, on === true))} />
              <span>{r.name ? text(r.name) : r.id}</span>
              <span className="font-mono text-xs text-muted-foreground">{r.permissions.join(" ")}</span>
            </Label>
          ))}
        </Section>
      ) : null}

      <div className="flex items-center justify-end gap-3">
        {missingSecrets.length ? <span className="text-sm text-muted-foreground">{t("plan.missingSecrets")}</span> : null}
        <Button onClick={() => void submit()} disabled={busy || blocked || missingSecrets.length > 0} data-testid="install-submit">
          {plan.from ? t("plan.submitUpgrade") : t("plan.submit")}
        </Button>
      </div>
    </div>
  );
}
