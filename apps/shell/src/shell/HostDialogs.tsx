import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input } from "@bizsnap/ui/components";
import { ShieldCheckIcon } from "lucide-react";
import { useState } from "react";
import { useShell } from "./context";
import { refusal, useCurrentDialog, type HostDialog } from "./dialogs";

/**
 * The dialogs the Shell draws for apps: confirmations, prompts and permission requests. They are part of the Shell page,
 * above every frame, so an app can neither draw nor cover them.
 */
export function HostDialogs() {
  const { dialogs, t } = useShell();
  const d = useCurrentDialog(dialogs);
  if (!d) return null;
  const close = () => dialogs.answer(d.id, refusal(d));

  if (d.kind === "prompt") return <PromptDialog key={d.id} d={d} close={close} answer={(v) => dialogs.answer(d.id, v)} />;

  if (d.kind === "confirm") {
    const o = d.options;
    return (
      <Dialog open onOpenChange={(open) => !open && close()}>
        <DialogContent showCloseButton={false} data-testid="host-confirm" className="max-w-md">
          <DialogHeader>
            <DialogTitle>{o.title}</DialogTitle>
            {o.description && <DialogDescription className="whitespace-pre-line">{o.description}</DialogDescription>}
            {d.appName && <p className="text-xs text-muted-foreground">{t("confirm.from", { app: d.appName })}</p>}
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={close}>
              {o.cancelLabel ?? t("common.cancel")}
            </Button>
            <Button variant={o.destructive ? "destructive" : "default"} autoFocus onClick={() => dialogs.answer(d.id, true)}>
              {o.confirmLabel ?? t("common.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  const p = d.prompt;
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent showCloseButton={false} data-testid="host-permission" className="max-w-md">
        <DialogHeader>
          <div className="mb-1 flex size-10 items-center justify-center rounded-full bg-muted">
            <ShieldCheckIcon className="size-5" />
          </div>
          <DialogTitle>{t("perm.title", { app: d.appName })}</DialogTitle>
          <DialogDescription>{t("perm.intro")}</DialogDescription>
        </DialogHeader>
        <ul className="space-y-2 text-sm">
          {p.permissions.map((x) => (
            <li key={x.name} className="rounded-md border px-3 py-2">
              <div>{x.reason ?? x.name}</div>
              <code className="text-xs text-muted-foreground">{x.name}</code>
            </li>
          ))}
        </ul>
        {p.reason && (
          <p className="text-sm text-muted-foreground">
            {t("perm.appReason")} <q>{p.reason}</q>
          </p>
        )}
        <DialogFooter className="sm:justify-between">
          <Button variant="ghost" onClick={() => dialogs.answer(d.id, "deny-always")}>
            {t("perm.denyAlways")}
          </Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button variant="outline" autoFocus onClick={close}>
              {t("perm.deny")}
            </Button>
            <Button onClick={() => dialogs.answer(d.id, "allow")}>{t("perm.allow")}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PromptDialog({ d, close, answer }: { d: Extract<HostDialog, { kind: "prompt" }>; close: () => void; answer: (v: string) => void }) {
  const { t } = useShell();
  const o = d.options;
  const [value, setValue] = useState(o.defaultValue ?? "");
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent showCloseButton={false} data-testid="host-prompt" className="max-w-md">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            answer(value);
          }}
        >
          <DialogHeader>
            <DialogTitle>{o.title}</DialogTitle>
            {o.description && <DialogDescription className="whitespace-pre-line">{o.description}</DialogDescription>}
            {d.appName && <p className="text-xs text-muted-foreground">{t("confirm.from", { app: d.appName })}</p>}
          </DialogHeader>
          <Input autoFocus value={value} maxLength={1000} placeholder={o.placeholder} aria-label={o.title} onChange={(e) => setValue(e.target.value)} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              {o.cancelLabel ?? t("common.cancel")}
            </Button>
            <Button type="submit">{o.confirmLabel ?? t("common.confirm")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
