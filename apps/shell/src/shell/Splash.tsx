import { translator, uiLocale } from "../i18n";

/** The page while the Shell starts, or why it could not, with a way to try again. */
export function Splash({ error, onRetry }: { error?: string; onRetry?: () => void }) {
  const t = translator(uiLocale(navigator.language));
  return (
    <div className="flex h-full items-center justify-center p-6" role="status">
      {error ? (
        <div className="max-w-md text-center" data-testid="splash-error">
          <p className="text-base font-medium">BizSnap</p>
          <p className="mt-2 text-sm text-muted-foreground">{error}</p>
          {onRetry && (
            <button type="button" className="mt-4 rounded-md border px-3 py-1.5 text-sm hover:bg-accent" onClick={onRetry}>
              {t("common.retry")}
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-3 text-muted-foreground">
          <span className="size-2 animate-pulse rounded-full bg-current" />
          <span className="text-sm">BizSnap</span>
        </div>
      )}
    </div>
  );
}
