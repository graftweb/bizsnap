import { Button, FormSection, Input, Label, Separator } from "@bizsnap/ui/components";
import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ApiError } from "../api/http";
import type { AppPermissions, Prefs, ThemePreference } from "../api/types";
import { LOCALES, type MessageKey } from "../i18n";
import { Page } from "../layout/AppLayout";
import { cn } from "../lib/utils";
import { useShell } from "../shell/context";

const SELECT = "h-(--bs-control-height) w-full rounded-lg border border-input bg-transparent px-2.5 text-sm";

/** The time zones the browser knows, with the user's own first when it is not among them. */
function timeZones(current: string): string[] {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return all.includes(current) ? all : [current, ...all];
}

/** The user's own settings: profile, appearance, password, and what they allowed apps to do. */
export function SettingsPage() {
  const { t } = useShell();
  return (
    <Page title={t("settings.title")}>
      <div className="flex flex-col gap-8">
        <ProfileSection />
        <Separator />
        <AppearanceSection />
        <Separator />
        <PasswordSection />
        <Separator />
        <PermissionsSection />
      </div>
    </Page>
  );
}

function ProfileSection() {
  const { t, session, updateUser } = useShell();
  const user = session.user;
  const [name, setName] = useState(user.name);
  const [timeZone, setTimeZone] = useState(user.timeZone);
  const [busy, setBusy] = useState(false);
  const zones = useMemo(() => timeZones(user.timeZone), [user.timeZone]);
  const changed = name.trim() !== user.name || timeZone !== user.timeZone;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await updateUser({ ...(name.trim() !== user.name ? { name: name.trim() } : {}), ...(timeZone !== user.timeZone ? { timeZone } : {}) });
      toast.success(t("settings.saved"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <FormSection title={t("settings.profile")} description={t("settings.profileHint")}>
      <form className="flex flex-col gap-(--bs-field-gap)" onSubmit={(e) => void submit(e)} data-testid="profile-form">
        <div className="space-y-1.5">
          <Label htmlFor="profile-name">{t("settings.name")}</Label>
          <Input id="profile-name" value={name} maxLength={100} required onChange={(e) => setName(e.target.value)} />
        </div>
        {user.email && (
          <div className="space-y-1.5">
            <Label htmlFor="profile-email">{t("settings.email")}</Label>
            <Input id="profile-email" value={user.email} readOnly disabled />
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="profile-tz">{t("settings.timeZone")}</Label>
          <select id="profile-tz" className={SELECT} value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Button type="submit" disabled={!changed || busy || !name.trim()}>
            {t("common.save")}
          </Button>
        </div>
      </form>
    </FormSection>
  );
}

function Choice<V extends string | number>({ label, value, options, onChange, testId }: { label: string; value: V; options: { value: V; label: string; icon?: typeof SunIcon }[]; onChange(v: V): void; testId: string }) {
  return (
    <div className="space-y-1.5">
      <div className="text-sm font-medium">{label}</div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            data-testid={testId + "-" + o.value}
            onClick={() => onChange(o.value)}
            className={cn("flex items-center gap-2 rounded-md border px-3 py-2 text-sm", value === o.value ? "border-primary bg-accent" : "hover:bg-accent/50")}
          >
            {o.icon && <o.icon className="size-4" />}
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function AppearanceSection() {
  const { t, prefs, updatePrefs, locale, updateUser } = useShell();
  const set = (patch: Partial<Prefs>) => updatePrefs((p) => ({ ...p, ...patch }));
  return (
    <FormSection title={t("settings.appearance")} description={t("settings.appearanceHint")}>
      <Choice<ThemePreference>
        label={t("theme.label")}
        value={prefs.theme}
        testId="theme"
        onChange={(theme) => set({ theme })}
        options={[
          { value: "light", label: t("theme.light"), icon: SunIcon },
          { value: "dark", label: t("theme.dark"), icon: MoonIcon },
          { value: "system", label: t("theme.system"), icon: MonitorIcon },
        ]}
      />
      <div className="space-y-1.5">
        <Label htmlFor="locale">{t("locale.label")}</Label>
        <select
          id="locale"
          className={SELECT}
          value={locale}
          onChange={(e) => {
            set({ locale: e.target.value });
            // Apps read the language from the profile (bizsnap.user.me) too.
            updateUser({ locale: e.target.value }).catch(() => undefined);
          }}
        >
          {LOCALES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </div>
      <Choice<"comfortable" | "compact">
        label={t("settings.density")}
        value={prefs.density ?? "comfortable"}
        testId="density"
        onChange={(density) => set({ density })}
        options={[
          { value: "comfortable", label: t("settings.densityComfortable") },
          { value: "compact", label: t("settings.densityCompact") },
        ]}
      />
      <Choice<number>
        label={t("settings.fontScale")}
        value={prefs.fontScale ?? 1}
        testId="font-scale"
        onChange={(fontScale) => set({ fontScale })}
        options={[
          { value: 0.9, label: t("settings.fontSmall") },
          { value: 1, label: t("settings.fontDefault") },
          { value: 1.1, label: t("settings.fontLarge") },
        ]}
      />
    </FormSection>
  );
}

function PasswordSection() {
  const { t, api } = useShell();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<MessageKey | string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (next.length < 10) return setError("password.tooShort");
    if (next !== repeat) return setError("password.mismatch");
    setError(null);
    setBusy(true);
    try {
      await api.changePassword(current, next);
      setCurrent("");
      setNext("");
      setRepeat("");
      toast.success(t("settings.passwordChanged"));
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? "password.wrong" : err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const field = (id: string, label: MessageKey, value: string, onChange: (v: string) => void, autoComplete: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{t(label)}</Label>
      <Input id={id} type="password" autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
  return (
    <FormSection title={t("settings.password")} description={t("settings.passwordHint")}>
      <form className="flex flex-col gap-(--bs-field-gap)" onSubmit={(e) => void submit(e)} data-testid="password-form">
        {field("pw-current", "password.current", current, setCurrent, "current-password")}
        {field("pw-next", "password.next", next, setNext, "new-password")}
        {field("pw-repeat", "password.repeat", repeat, setRepeat, "new-password")}
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error.startsWith("password.") ? t(error as MessageKey) : error}
          </p>
        )}
        <div>
          <Button type="submit" disabled={busy || !current || !next || !repeat}>
            {t("settings.passwordSubmit")}
          </Button>
        </div>
      </form>
    </FormSection>
  );
}

function PermissionsSection() {
  const { t, api, appName, broker, text } = useShell();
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

  return (
    <FormSection title={t("settings.permissions")} description={t("settings.permissionsHint")}>
      {perms === null ? (
        <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
      ) : perms.every((p) => p.consented.length === 0) ? (
        <p className="text-sm text-muted-foreground">{t("settings.permissionsEmpty")}</p>
      ) : (
        <ul className="divide-y rounded-lg border" data-testid="permissions">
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
    </FormSection>
  );
}
