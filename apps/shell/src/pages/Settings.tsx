import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { AppPermissions, ThemePreference } from "../api/types";
import { Button } from "../components/ui/button";
import { LOCALES } from "../i18n";
import { Page } from "../layout/AppLayout";
import { cn } from "../lib/utils";
import { useShell } from "../shell/context";

export function SettingsPage() {
  const { t, prefs, updatePrefs, locale, api, appName, broker, text } = useShell();
  const [perms, setPerms] = useState<AppPermissions[] | null>(null);
  useEffect(() => {
    api.myPermissions().then(setPerms, () => setPerms([]));
  }, [api]);

  const revoke = async (appId: string, permission: string) => {
    try {
      await api.revoke(appId, [permission]);
      broker.invalidate(appId);
      setPerms(await api.myPermissions());
    } catch (e) {
      toast.error(String(e));
    }
  };

  const themes: { id: ThemePreference; icon: typeof SunIcon; label: string }[] = [
    { id: "light", icon: SunIcon, label: t("theme.light") },
    { id: "dark", icon: MoonIcon, label: t("theme.dark") },
    { id: "system", icon: MonitorIcon, label: t("theme.system") },
  ];

  return (
    <Page title={t("settings.title")}>
      <section className="mb-8 space-y-4">
        <h2 className="text-base font-medium">{t("settings.appearance")}</h2>
        <div>
          <div className="mb-2 text-sm text-muted-foreground">{t("theme.label")}</div>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("theme.label")}>
            {themes.map((th) => (
              <button
                key={th.id}
                type="button"
                role="radio"
                aria-checked={prefs.theme === th.id}
                data-testid={"theme-" + th.id}
                onClick={() => updatePrefs((p) => ({ ...p, theme: th.id }))}
                className={cn("flex items-center gap-2 rounded-md border px-3 py-2 text-sm", prefs.theme === th.id ? "border-primary bg-accent" : "hover:bg-accent/50")}
              >
                <th.icon className="size-4" />
                {th.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="mb-2 block text-sm text-muted-foreground" htmlFor="locale">
            {t("locale.label")}
          </label>
          <select
            id="locale"
            className="h-9 rounded-md border bg-background px-3 text-sm"
            value={locale}
            onChange={(e) => updatePrefs((p) => ({ ...p, locale: e.target.value }))}
          >
            {LOCALES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
      </section>
      <section className="space-y-3">
        <h2 className="text-base font-medium">{t("settings.permissions")}</h2>
        {perms === null ? (
          <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
        ) : perms.every((p) => p.consented.length === 0) ? (
          <p className="text-sm text-muted-foreground">{t("settings.permissionsEmpty")}</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {perms.flatMap((p) =>
              p.consented.map((c) => {
                const reason = p.requested.find((r) => r.permission === c.permission)?.reason;
                return (
                  <li key={p.app + c.permission} className="flex items-center gap-4 p-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{appName(p.app)}</div>
                      <div className="truncate text-sm text-muted-foreground">{reason ? text(reason) : c.permission}</div>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => void revoke(p.app, c.permission)}>
                      {t("settings.revoke")}
                    </Button>
                  </li>
                );
              }),
            )}
          </ul>
        )}
      </section>
    </Page>
  );
}
