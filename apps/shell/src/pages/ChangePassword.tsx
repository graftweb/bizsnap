import { Button, Input, Label } from "@bizsnap/ui/components";
import { useState, type FormEvent } from "react";
import { ApiError } from "../api/http";
import type { Session, ShellApi } from "../api/types";
import { translator, uiLocale } from "../i18n";

/** A user who must change their password does that first; the backend ends the session afterwards. */
export function ChangePasswordPage({ api, session, onDone }: { api: ShellApi; session: Session; onDone: () => void }) {
  const t = translator(uiLocale(session.user.locale || navigator.language));
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (next.length < 10) return setError(t("password.tooShort"));
    if (next !== repeat) return setError(t("password.mismatch"));
    setBusy(true);
    setError(null);
    try {
      await api.changePassword(current, next);
      await api.logout().catch(() => undefined);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? t("password.wrong") : err instanceof ApiError && err.code === "E_INVALID" ? t("password.tooShort") : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full items-center justify-center overflow-auto bg-muted/40 p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-6 rounded-xl border bg-background p-8 shadow-sm">
        <div className="space-y-1">
          <h1 className="text-lg font-semibold">{t("password.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("password.intro")}</p>
        </div>
        <input type="text" name="username" autoComplete="username" value={session.user.email ?? session.user.name} readOnly hidden />
        <div className="space-y-2">
          <Label htmlFor="current">{t("password.current")}</Label>
          <Input id="current" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="next">{t("password.next")}</Label>
          <Input id="next" type="password" autoComplete="new-password" required value={next} onChange={(e) => setNext(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="repeat">{t("password.repeat")}</Label>
          <Input id="repeat" type="password" autoComplete="new-password" required value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={busy}>
          {t("password.submit")}
        </Button>
      </form>
    </div>
  );
}
