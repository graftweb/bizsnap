/**
 * Stand-ins for the BizSnap Shell in Graft's simulated host (/__graft/dev): the methods of every Shell contract,
 * the context (theme, locale, params) and a small toolbar to switch the theme and density. In graft.dev.ts:
 *
 *   import { devShell } from "@bizsnap/dev";
 *   export default devShell({ params: { … } });
 */
import { Audit, Nav, Perm, Ui, User, Widget, covers, type ConfirmOptions, type NavOptions, type NavTarget, type PermissionResult, type ToastOptions, type UserInfo } from "@bizsnap/sdk";
import { brandTokens, resolveMode, systemPrefersDark, type Density, type ThemePreference } from "@bizsnap/ui";

export interface DevShellOptions {
  /** The signed-in user bizsnap.user.me() returns. */
  user?: Partial<UserInfo>;
  /** What the app gets as app.context.params (a widget's WidgetParams, for instance). */
  params?: Record<string, unknown>;
  locale?: string;
  /** Permissions the app already has; perm.request asks (window.confirm) for the others. */
  granted?: string[];
  /** A tenant brand colour to try, as OKLCH chroma and hue. */
  brand?: { chroma: number; hue: number };
  /** Show the toolbar (theme, density) on the dev host page. Default true. */
  toolbar?: boolean;
}

export interface DevShell {
  methods: Record<string, (...args: any[]) => unknown>;
  /** Read by the dev host each time the app connects: the toolbar changes it, then reloads the app. */
  context: Record<string, unknown>;
}

const STORE = "bizsnap.dev";

interface Prefs {
  theme: ThemePreference;
  density: Density;
}

function loadPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(STORE) ?? "{}") as Partial<Prefs>;
    return { theme: p.theme ?? "system", density: p.density ?? "comfortable" };
  } catch {
    return { theme: "system", density: "comfortable" };
  }
}

function log(...args: unknown[]): void {
  console.info("[bizsnap dev]", ...args);
}

function toast(o: ToastOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const box = document.createElement("div");
    box.setAttribute("role", "status");
    box.style.cssText =
      "position:fixed;top:12px;left:12px;z-index:10;max-width:320px;padding:10px 12px;border-radius:8px;font:13px system-ui;" +
      "background:#1f2937;color:#fff;box-shadow:0 4px 12px rgb(0 0 0 / 20%);display:flex;gap:8px;align-items:center";
    box.textContent = (o.level ? "[" + o.level + "] " : "") + o.title + (o.description ? " — " + o.description : "");
    let done = false;
    const close = (v: boolean) => {
      if (done) return;
      done = true;
      box.remove();
      resolve(v);
    };
    if (o.action) {
      const b = document.createElement("button");
      b.textContent = o.action.label;
      b.onclick = () => close(true);
      box.append(b);
    }
    box.onclick = (e) => e.target === box && close(false);
    document.body.append(box);
    const ms = o.durationMs ?? 5000;
    if (ms > 0) setTimeout(() => close(false), ms);
  });
}

function hrefFor(target: NavTarget): string {
  return "path" in target ? target.path : "/" + target.app + (target.route ?? "/");
}

/** The methods of the Shell's contracts, and the context, for graft.dev.ts. */
export function devShell(options: DevShellOptions = {}): DevShell {
  const granted = new Set(options.granted ?? []);
  const has = (p: string) => [...granted].some((g) => covers(g, p));
  const user: UserInfo = {
    id: "dev-user",
    name: "Dev User",
    email: "dev@example.com",
    locale: options.locale ?? "zh-CN",
    timeZone: "Asia/Shanghai",
    roles: ["admin"],
    tenant: { id: "dev", name: "Dev Tenant" },
    ...options.user,
  };

  const context: Record<string, unknown> = { params: options.params ?? {}, locale: user.locale };
  const applyPrefs = (p: Prefs) => {
    const mode = resolveMode(p.theme, systemPrefersDark());
    context.theme = { mode, tokens: { ...(options.brand ? brandTokens(options.brand, mode) : {}), "--bs-density": p.density } };
  };
  applyPrefs(loadPrefs());

  const m = (ref: { name: string }, fn: (...args: any[]) => unknown) => [ref.name, fn] as const;
  const methods = Object.fromEntries([
    m(User.methods.me, () => user),
    m(Nav.methods.open, (target: NavTarget, o?: NavOptions) => {
      log("nav.open", target, o ?? {});
      void toast({ title: "nav.open → " + hrefFor(target), level: "info" });
    }),
    m(Nav.methods.hrefFor, (target: NavTarget) => hrefFor(target)),
    m(Nav.methods.closePanel, () => log("nav.closePanel")),
    m(Ui.methods.toast, (o: ToastOptions) => toast(o)),
    m(Ui.methods.confirm, (o: ConfirmOptions) => window.confirm(o.title + (o.description ? "\n\n" + o.description : ""))),
    m(Ui.methods.shortcut, (key: unknown) => (log("ui.shortcut", key), false)),
    m(Perm.methods.check, (perms: string[]) => Object.fromEntries(perms.map((p) => [p, has(p)]))),
    m(Perm.methods.request, (perms: string[], o?: { reason?: string }): PermissionResult => {
      const missing = perms.filter((p) => !has(p));
      if (missing.length && window.confirm("Allow this app:\n" + missing.join("\n") + (o?.reason ? "\n\n" + o.reason : ""))) for (const p of missing) granted.add(p);
      return { granted: perms.filter(has), denied: perms.filter((p) => !has(p)) };
    }),
    m(Audit.methods.log, (entry: unknown) => log("audit.log", entry)),
    m(Widget.methods.setTitle, (t: string | null) => log("widget.setTitle", t)),
    m(Widget.methods.setBadge, (b: string | null) => log("widget.setBadge", b)),
    m(Widget.methods.openSettings, () => log("widget.openSettings")),
  ]);

  if (options.toolbar !== false && typeof document !== "undefined") {
    const install = () => toolbar((p) => {
      localStorage.setItem(STORE, JSON.stringify(p));
      applyPrefs(p);
      // The dev host reads the context when the app connects: reload the app's frame.
      const frame = document.querySelector("iframe");
      if (frame) frame.src = frame.src;
    });
    if (document.body) install();
    else addEventListener("DOMContentLoaded", install, { once: true });
  }
  return { methods, context };
}

function toolbar(onChange: (p: Prefs) => void): void {
  const prefs = loadPrefs();
  const bar = document.createElement("div");
  bar.style.cssText =
    "position:fixed;bottom:12px;left:12px;z-index:10;display:flex;gap:6px;align-items:center;padding:6px 8px;border-radius:8px;" +
    "font:12px system-ui;background:#fff;color:#111;border:1px solid #ddd;box-shadow:0 2px 8px rgb(0 0 0 / 12%)";
  const select = <T extends string>(label: string, values: T[], value: T, set: (v: T) => void) => {
    const s = document.createElement("select");
    s.setAttribute("aria-label", label);
    for (const v of values) s.append(new Option(label + ": " + v, v, false, v === value));
    s.onchange = () => set(s.value as T);
    return s;
  };
  bar.append(
    "BizSnap",
    select<ThemePreference>("theme", ["system", "light", "dark"], prefs.theme, (theme) => onChange({ ...loadPrefs(), theme })),
    select<Density>("density", ["comfortable", "compact"], prefs.density, (density) => onChange({ ...loadPrefs(), density })),
  );
  document.body.append(bar);
}
