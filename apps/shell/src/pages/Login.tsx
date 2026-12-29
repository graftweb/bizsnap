import { useState, type FormEvent } from "react";
import { ApiError } from "../api/http";
import type { Session, ShellApi } from "../api/types";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { translator, uiLocale } from "../i18n";

export function LoginPage({ api, onSignedIn }: { api: ShellApi; onSignedIn: (s: Session) => void }) {
  const t = translator(uiLocale(navigator.language));
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSignedIn(await api.login(login.trim(), password));
    } catch (err) {
      setError(err instanceof ApiError && err.code === "E_RATE_LIMITED" ? t("login.locked") : t("login.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full items-center justify-center overflow-auto bg-muted/40 p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-6 rounded-xl border bg-background p-8 shadow-sm">
        <div className="space-y-1">
          <div className="text-lg font-semibold">{t("app.name")}</div>
          <h1 className="text-sm text-muted-foreground">{t("login.title")}</h1>
        </div>
        <div className="space-y-2">
          <Label htmlFor="login">{t("login.login")}</Label>
          <Input id="login" name="login" autoComplete="username" required value={login} onChange={(e) => setLogin(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">{t("login.password")}</Label>
          <Input id="password" name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={busy}>
          {t("login.submit")}
        </Button>
      </form>
    </div>
  );
}
