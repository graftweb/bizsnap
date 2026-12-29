import { Button, EmptyState } from "@bizsnap/ui/components";
import { ApiError } from "../api/http";
import { useAdminT } from "./i18n";

/** Why a page could not load, with a retry. A missing backend (the in-browser mock) gets its own hint. */
export function LoadError({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  const t = useAdminT();
  const offline = !(error instanceof ApiError) || error.status === 404;
  return (
    <EmptyState
      title={t("loadFailed")}
      description={offline ? t("notAvailable") : error.message}
      action={onRetry ? <Button variant="outline" size="sm" onClick={onRetry}>{t("retry")}</Button> : undefined}
    />
  );
}

/** A date and time in the user's language, or "never". */
export function When({ at, locale }: { at?: string; locale: string }) {
  const t = useAdminT();
  if (!at) return <span className="text-muted-foreground">{t("never")}</span>;
  const d = new Date(at);
  return <time dateTime={at} title={d.toISOString()}>{d.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}</time>;
}
