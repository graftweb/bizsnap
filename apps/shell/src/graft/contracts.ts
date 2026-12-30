import { Audit, Nav, Perm, SHELL_CONTRACTS, Ui, User, Widget, type ConfirmOptions, type NavOptions, type ShortcutInfo, type ToastOptions, type UserInfo } from "@bizsnap/sdk";
import type { ExposeOptions, GraftHost, NavigateRequest } from "@graftweb/host";
import { GraftError, graftUi, type CallContext, type MethodRef, type Source } from "@graftweb/protocol";
import type { ShellAuditEntry } from "../api/types";
import type { CatalogIndex } from "../catalog";
import sdkContractsSource from "../../../../packages/sdk/src/contracts.ts?raw";
import { checkAuditEntry } from "./audit";
import { contractSources } from "./contract-sources";
import { graftConfirm, graftPrompt, graftShortcut, graftToast, navigateTarget, type PromptDialogOptions } from "./graft-ui";
import { resolveNavTarget, resolvePanelTarget } from "./nav";
import type { PermissionBroker } from "./permissions";
import { RateLimiter } from "./rate-limit";

/** What a widget instance's frame offers (the dashboard registers one per placed widget). */
export interface WidgetFrame {
  setTitle(title: string | null): void;
  setBadge(badge: string | null): void;
  openSettings(): void;
}

/** The Shell's side of its contracts. */
export interface ShellServices {
  index(): CatalogIndex;
  user(): UserInfo;
  navigate(path: string, options: { replace?: boolean }): void;
  openTab(path: string): void;
  openPanel(app: string, route: string, options: { replace?: boolean }): void;
  closePanel(): void;
  toast(appId: string, options: ToastOptions): Promise<boolean>;
  confirm(appId: string, options: ConfirmOptions): Promise<boolean>;
  prompt(appId: string, options: PromptDialogOptions): Promise<string | null>;
  shortcut(appId: string, key: ShortcutInfo): boolean;
  permissions: PermissionBroker;
  audit(entry: ShellAuditEntry): void;
  widget(instanceId: string): WidgetFrame | undefined;
}

type FnOf<R> = R extends MethodRef<infer F> ? F : never;

/** Registers a contract method, with the call context first (it stays there when a caller leaves arguments out). */
function serve<R extends MethodRef>(
  host: GraftHost,
  ref: R,
  impl: (ctx: CallContext, ...args: Partial<Parameters<FnOf<R>>>) => ReturnType<FnOf<R>> | Promise<Awaited<ReturnType<FnOf<R>>>>,
  opts?: ExposeOptions,
): () => void {
  return host.expose(ref.name, impl, { ...(ref.options.description ? { description: ref.options.description } : {}), ...opts, context: "first" });
}

function appOf(ctx: CallContext): string {
  if (ctx.caller.kind !== "app") throw new GraftError("E_ACCESS_DENIED", "only apps call the Shell's methods");
  return ctx.caller.appId;
}

const str = (v: unknown, max: number, what: string): string => {
  if (typeof v !== "string" || v.length === 0) throw new TypeError(what + " must be a non-empty string");
  return v.slice(0, max);
};
const optStr = (v: unknown, max: number): string | undefined => (typeof v === "string" && v ? v.slice(0, max) : undefined);

function toastOptions(v: unknown): ToastOptions {
  const o = (v ?? {}) as Record<string, unknown>;
  const out: ToastOptions = { title: str(o.title, 200, "title") };
  const description = optStr(o.description, 1000);
  if (description) out.description = description;
  if (o.level === "info" || o.level === "success" || o.level === "warning" || o.level === "error") out.level = o.level;
  const label = optStr((o.action as { label?: unknown } | undefined)?.label, 40);
  if (label) out.action = { label };
  if (typeof o.durationMs === "number" && o.durationMs >= 0) out.durationMs = Math.min(o.durationMs, 60_000);
  return out;
}

function confirmOptions(v: unknown): ConfirmOptions {
  const o = (v ?? {}) as Record<string, unknown>;
  const out: ConfirmOptions = { title: str(o.title, 200, "title") };
  const description = optStr(o.description, 2000);
  if (description) out.description = description;
  const confirmLabel = optStr(o.confirmLabel, 40);
  if (confirmLabel) out.confirmLabel = confirmLabel;
  const cancelLabel = optStr(o.cancelLabel, 40);
  if (cancelLabel) out.cancelLabel = cancelLabel;
  if (o.destructive === true) out.destructive = true;
  return out;
}

function shortcutInfo(v: unknown): ShortcutInfo {
  const o = (v ?? {}) as Record<string, unknown>;
  const out: ShortcutInfo = { key: str(o.key, 32, "key") };
  for (const k of ["ctrlKey", "metaKey", "altKey", "shiftKey"] as const) if (o[k] === true) out[k] = true;
  return out;
}

/** Registers every method of the Shell's contracts on the host. Returns a function that removes them. */
export function exposeShellContracts(host: GraftHost, s: ShellServices): () => void {
  const ui = new RateLimiter(5, 0.5);
  const dialogs = new RateLimiter(3, 0.1);
  const audit = new RateLimiter(50, 10);
  const limited = (limiter: RateLimiter, key: string) => {
    if (!limiter.take(key)) throw new GraftError("E_BACKPRESSURE", "too many requests from " + key, { hint: "The Shell limits how often an app may do this." });
  };
  const widgetOf = (ctx: CallContext) => {
    appOf(ctx);
    const w = ctx.caller.kind === "app" ? s.widget(ctx.caller.instanceId) : undefined;
    if (!w) throw new GraftError("E_ACCESS_DENIED", "only widgets on a dashboard call bizsnap.widget");
    return w;
  };
  const offs = [
    serve(host, User.methods.me, (ctx) => {
      appOf(ctx);
      return s.user();
    }),
    serve(host, Nav.methods.open, (ctx, target, options) => {
      appOf(ctx);
      const o = (options ?? {}) as NavOptions;
      if (o.panel === true) {
        const p = resolvePanelTarget(s.index(), target!);
        s.openPanel(p.app, p.route, { replace: o.replace === true });
        return;
      }
      const path = resolveNavTarget(s.index(), target!);
      if (o.newTab === true) s.openTab(path);
      else s.navigate(path, { replace: o.replace === true });
    }),
    serve(host, Nav.methods.closePanel, (ctx) => {
      appOf(ctx);
      s.closePanel();
    }),
    serve(host, Nav.methods.hrefFor, (ctx, target) => {
      appOf(ctx);
      return resolveNavTarget(s.index(), target!);
    }),
    serve(host, Ui.methods.toast, (ctx, options) => {
      const app = appOf(ctx);
      const o = toastOptions(options);
      limited(ui, app);
      return s.toast(app, o);
    }),
    // Dialogs wait for the user: no deadline applies, only cancelling the call.
    serve(
      host,
      Ui.methods.confirm,
      (ctx, options) => {
        const app = appOf(ctx);
        const o = confirmOptions(options);
        limited(dialogs, app);
        return s.confirm(app, o);
      },
      { interactive: true },
    ),
    serve(host, Ui.methods.shortcut, (ctx, key) => s.shortcut(appOf(ctx), shortcutInfo(key))),
    // Graft's standard graft.ui.*, for apps written for any Graft host: the same toasts, dialogs and limits.
    serve(host, graftUi.methods.toast, (ctx, message, options) => {
      const app = appOf(ctx);
      const o = graftToast(message, options);
      limited(ui, app);
      void s.toast(app, o);
    }),
    serve(
      host,
      graftUi.methods.confirm,
      (ctx, message, options) => {
        const app = appOf(ctx);
        const o = graftConfirm(message, options);
        limited(dialogs, app);
        return s.confirm(app, o);
      },
      { interactive: true },
    ),
    serve(
      host,
      graftUi.methods.prompt,
      (ctx, message, options) => {
        const app = appOf(ctx);
        const o = graftPrompt(message, options);
        limited(dialogs, app);
        return s.prompt(app, o);
      },
      { interactive: true },
    ),
    serve(host, graftUi.methods.shortcut, (ctx, keys) => {
      s.shortcut(appOf(ctx), graftShortcut(keys));
    }),
    serve(host, Perm.methods.check, (ctx, permissions) => s.permissions.check(appOf(ctx), permissions)),
    serve(host, Perm.methods.request, (ctx, permissions, options) => s.permissions.request(appOf(ctx), permissions, (options as { reason?: unknown } | undefined)?.reason), { interactive: true }),
    serve(host, Audit.methods.log, (ctx, entry) => {
      const app = appOf(ctx);
      const e = checkAuditEntry(entry);
      limited(audit, app);
      s.audit({ ...e, appId: app, ...(ctx.callerVersion ? { appVersion: ctx.callerVersion } : {}), at: new Date().toISOString() });
    }),
    serve(host, Widget.methods.setTitle, (ctx, title) => widgetOf(ctx).setTitle(title === null ? null : str(title, 80, "title"))),
    serve(host, Widget.methods.setBadge, (ctx, badge) => widgetOf(ctx).setBadge(badge === null ? null : str(badge, 12, "badge"))),
    serve(host, Widget.methods.openSettings, (ctx) => widgetOf(ctx).openSettings()),
  ];
  // In the host's capability description, with their TypeScript source (describeForAI).
  const sources = contractSources(sdkContractsSource);
  for (const c of SHELL_CONTRACTS) {
    const source = sources.get(c.namespace);
    offs.push(host.contracts.publish(c, source ? { source } : {}));
  }
  return () => offs.forEach((off) => off());
}

/** policy.onNavigateRequest: app.navigateHost goes where bizsnap.nav open() would, and is refused where it would fail. */
export function navigateRequestHandler(s: Pick<ShellServices, "index" | "navigate" | "openTab">): (req: NavigateRequest, caller: Source) => boolean {
  return (req, caller) => {
    if (caller.kind !== "app") return false;
    let path: string;
    try {
      path = resolveNavTarget(s.index(), navigateTarget(req));
    } catch {
      return false;
    }
    if (req.newTab) s.openTab(path);
    else s.navigate(path, { replace: req.replace });
    return true;
  };
}
