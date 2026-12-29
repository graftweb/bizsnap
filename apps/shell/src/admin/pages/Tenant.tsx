import { useEffect, useState } from "react";
import { Button, Card, CardContent, Input, Label } from "@bizsnap/ui/components";
import { useAdminApi } from "../context";
import { useAdminT } from "../i18n";
import { LoadError, useAction } from "../parts";
import { useData } from "../use-data";

/** The tenant's name, branding and defaults. */
export function TenantPage() {
  const api = useAdminApi();
  const t = useAdminT();
  const tenant = useData(() => api.tenant.get(), [api]);
  const [f, setF] = useState({ name: "", logoUrl: "", brandColor: "", defaultLocale: "", defaultTimeZone: "", tokenTtlSeconds: "" });
  const [busy, act] = useAction();
  useEffect(() => {
    const d = tenant.data;
    if (d) setF({ name: d.name, logoUrl: d.logoUrl ?? "", brandColor: d.brandColor ?? "", defaultLocale: d.settings.defaultLocale, defaultTimeZone: d.settings.defaultTimeZone, tokenTtlSeconds: String(d.settings.tokenTtlSeconds) });
  }, [tenant.data]);
  if (tenant.error) return <LoadError error={tenant.error} onRetry={tenant.reload} />;
  const field = (k: keyof typeof f, label: string, hint?: string, type = "text") => (
    <div className="grid gap-1">
      <Label htmlFor={"t-" + k}>{label}</Label>
      <Input id={"t-" + k} type={type} value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))} />
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </div>
  );
  const save = () =>
    act(
      () =>
        api.tenant.update({
          name: f.name.trim(),
          logoUrl: f.logoUrl.trim() || null,
          brandColor: f.brandColor.trim() || null,
          settings: { defaultLocale: f.defaultLocale.trim(), defaultTimeZone: f.defaultTimeZone.trim(), tokenTtlSeconds: Number(f.tokenTtlSeconds) },
        }),
      t("common.saved"),
    ).then(tenant.reload);
  return (
    <Card>
      <CardContent className="grid max-w-xl gap-4 pt-6">
        {field("name", t("tenant.name"))}
        {field("logoUrl", t("tenant.logo"))}
        {field("brandColor", t("tenant.brand"), t("tenant.brandHint"))}
        {field("defaultLocale", t("tenant.locale"), "zh-CN, en")}
        {field("defaultTimeZone", t("tenant.timeZone"), "Asia/Shanghai")}
        {field("tokenTtlSeconds", t("tenant.ttl"), t("tenant.ttlHint"), "number")}
        <div>
          <Button onClick={() => void save()} disabled={busy || !f.name.trim()}>
            {t("common.save")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
