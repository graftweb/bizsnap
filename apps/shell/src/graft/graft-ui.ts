import type { ConfirmOptions, NavTarget, ShortcutInfo, ToastOptions } from "@bizsnap/sdk";
import type { NavigateRequest } from "@graftweb/host";

/**
 * Graft's standard host features (graft.ui.* and app.navigateHost), mapped onto the Shell's own: an app written for
 * any Graft host gets the Shell's toasts, dialogs, shortcuts and navigation, with the same checks and limits as the
 * bizsnap.* contracts.
 */

/** What the Shell's prompt dialog shows. */
export interface PromptDialogOptions {
  title: string;
  description?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

const text = (v: unknown, max: number): string | undefined => (typeof v === "string" && v ? v.slice(0, max) : undefined);

function message(v: unknown): string {
  if (typeof v !== "string" || v.length === 0) throw new TypeError("message must be a non-empty string");
  return v;
}

const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** graft.ui.toast(message, { kind, durationMs }). */
export function graftToast(msg: unknown, opts: unknown): ToastOptions {
  const o = record(opts);
  const out: ToastOptions = { title: message(msg).slice(0, 200) };
  if (o.kind === "info" || o.kind === "success" || o.kind === "warning" || o.kind === "error") out.level = o.kind;
  if (typeof o.durationMs === "number" && o.durationMs >= 0) out.durationMs = Math.min(o.durationMs, 60_000);
  return out;
}

/** The message is the title, unless a title is given: then it is the description. */
function titled(msg: unknown, o: Record<string, unknown>): { title: string; description?: string } {
  const m = message(msg);
  const title = text(o.title, 200);
  return title ? { title, description: m.slice(0, 2000) } : { title: m.slice(0, 200) };
}

/** graft.ui.confirm(message, { title, confirmLabel, cancelLabel, destructive }). */
export function graftConfirm(msg: unknown, opts: unknown): ConfirmOptions {
  const o = record(opts);
  const out: ConfirmOptions = titled(msg, o);
  const confirmLabel = text(o.confirmLabel, 40);
  if (confirmLabel) out.confirmLabel = confirmLabel;
  const cancelLabel = text(o.cancelLabel, 40);
  if (cancelLabel) out.cancelLabel = cancelLabel;
  if (o.destructive === true) out.destructive = true;
  return out;
}

/** graft.ui.prompt(message, { title, defaultValue, placeholder, confirmLabel, cancelLabel }). */
export function graftPrompt(msg: unknown, opts: unknown): PromptDialogOptions {
  const o = record(opts);
  const out: PromptDialogOptions = titled(msg, o);
  const defaultValue = text(o.defaultValue, 1000);
  if (defaultValue) out.defaultValue = defaultValue;
  const placeholder = text(o.placeholder, 200);
  if (placeholder) out.placeholder = placeholder;
  const confirmLabel = text(o.confirmLabel, 40);
  if (confirmLabel) out.confirmLabel = confirmLabel;
  const cancelLabel = text(o.cancelLabel, 40);
  if (cancelLabel) out.cancelLabel = cancelLabel;
  return out;
}

/** graft.ui.shortcut("Mod+K"): Graft's notation as the key event the Shell's shortcuts read. Mod is Ctrl or Cmd. */
export function graftShortcut(keys: unknown): ShortcutInfo {
  if (typeof keys !== "string" || keys.length === 0 || keys.length > 64) throw new TypeError("keys must be a key combination such as \"Mod+K\"");
  const parts = keys.split("+");
  const key = parts.pop()!;
  if (!key) throw new TypeError("keys must end with a key");
  const out: ShortcutInfo = { key };
  for (const p of parts) {
    const m = p.toLowerCase();
    if (m === "mod" || m === "ctrl" || m === "control") out.ctrlKey = true;
    else if (m === "meta" || m === "cmd") out.metaKey = true;
    else if (m === "alt" || m === "option") out.altKey = true;
    else if (m === "shift") out.shiftKey = true;
    else throw new TypeError("unknown modifier " + p);
  }
  return out;
}

/** app.navigateHost's target as one of the Shell's navigation targets. */
export function navigateTarget(req: NavigateRequest): NavTarget {
  return typeof req.to === "string" ? { path: req.to } : { app: req.to.app, route: req.to.route };
}
