import { useState } from "react";
import { toast } from "sonner";
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState } from "@bizsnap/ui/components";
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

/** A failed request as a toast: the message, and what the backend listed as wrong. */
export function toastError(e: unknown): void {
  const issues = e instanceof ApiError ? (e.detail?.issues as { path: string; message: string }[] | undefined) : undefined;
  toast.error(e instanceof Error ? e.message : String(e), issues?.length ? { description: issues.map((i) => i.message).join("\n") } : undefined);
}

/** Runs an action, with a busy flag and failures as toasts; resolves true when it succeeded. */
export function useAction(): [boolean, (run: () => Promise<unknown>, done?: string) => Promise<boolean>] {
  const [busy, setBusy] = useState(false);
  const act = async (run: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await run();
      if (done) toast.success(done);
      return true;
    } catch (e) {
      toastError(e);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return [busy, act];
}

/** A confirmation dialog for destructive actions. */
export function Confirm({ open, onOpenChange, title, body, action, onConfirm }: { open: boolean; onOpenChange(open: boolean): void; title: string; body?: string; action: string; onConfirm(): void }) {
  const t = useAdminT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {body ? <DialogDescription>{body}</DialogDescription> : null}
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              onOpenChange(false);
              onConfirm();
            }}
          >
            {action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Checkboxes for picking some of a list. */
export function CheckList({ options, value, onChange }: { options: { id: string; label: React.ReactNode; hint?: React.ReactNode }[]; value: string[]; onChange(value: string[]): void }) {
  return (
    <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border p-2">
      {options.map((o) => (
        <label key={o.id} className="flex cursor-pointer items-start gap-2 rounded px-1 py-0.5 text-sm hover:bg-muted/50">
          <Checkbox className="mt-0.5" checked={value.includes(o.id)} onCheckedChange={(on) => onChange(on === true ? [...value, o.id] : value.filter((v) => v !== o.id))} />
          <span>
            {o.label}
            {o.hint ? <span className="block text-xs text-muted-foreground">{o.hint}</span> : null}
          </span>
        </label>
      ))}
    </div>
  );
}
