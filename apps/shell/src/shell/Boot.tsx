import { TooltipProvider } from "@bizsnap/ui/components";
import type { Localized } from "@bizsnap/manifest";
import { Notify, Perm, type NotificationInfo, type ShortcutInfo, type ToastOptions } from "@bizsnap/sdk";
import type { GraftHost } from "@graftweb/host";
import { GraftHostProvider } from "@graftweb/react/host";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createBrowserRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { toast } from "sonner";
import { ApiError } from "../api/http";
import { DEFAULT_PREFS, type Catalog, type Prefs, type Session, type ShellApi, type ShellEvent } from "../api/types";
import { EMPTY_INDEX, indexCatalog, matchRoute, type CatalogIndex } from "../catalog";
import { Toaster } from "../components/toaster";
import { AuditSink } from "../graft/audit";
import { exposeBackendProxy, TokenCache } from "../graft/backend";
import { TimingStore } from "../graft/timing";
import { downloadPackage, syncCatalog, type SyncAction } from "../graft/catalog-sync";
import { exposeShellContracts, navigateRequestHandler, type WidgetFrame } from "../graft/contracts";
import { createShellHost, userContext } from "../graft/host";
import { resolveNavTarget } from "../graft/nav";
import { PermissionBroker } from "../graft/permissions";
import { translator, uiLocale, type MessageKey } from "../i18n";
import { localize } from "../lib/localize";
import { ChangePasswordPage } from "../pages/ChangePassword";
import { LoginPage } from "../pages/Login";
import { routes } from "../routes";
import { AppStatusStore, ShellContext, type ShellContextValue } from "./context";
import { DialogQueue } from "./dialogs";
import { HostDialogs } from "./HostDialogs";
import { NotificationStore } from "./notifications";
import { panelOf, withoutPanel, withPanel } from "../layout/panel";
import { Splash } from "./Splash";
import { resolveMode, systemPrefersDark } from "@bizsnap/ui";
import { shellTokens } from "./brand";
import { applyShellTheme } from "./theme";

/** Signs the user in, then runs the Shell for that session. */
export function Boot({ api }: { api: ShellApi }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  // Why the user is on the sign-in page again, if not by their own choice.
  const [notice, setNotice] = useState<MessageKey | null>(null);
  // The backend could not be reached at start: not a reason to ask the user to sign in.
  const [unreachable, setUnreachable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setUnreachable(false);
    api.session().then(setSession, (e: unknown) => {
      console.warn("bizsnap: the session could not be read", e);
      setUnreachable(true);
    });
  }, [api, attempt]);
  const signedOut = useCallback((why?: MessageKey) => {
    setNotice(why ?? null);
    setSession(null);
  }, []);
  if (session === undefined) return unreachable ? <Splash error={translator(uiLocale(navigator.language))("connection.startFailed")} onRetry={() => setAttempt((n) => n + 1)} /> : <Splash />;
  if (session === null) return <LoginPage api={api} notice={notice} onSignedIn={setSession} />;
  if (session.mustChangePassword) return <ChangePasswordPage api={api} session={session} onDone={() => signedOut("password.done")} />;
  return <SignedIn key={session.user.id} api={api} session={session} onSessionChange={setSession} onSignedOut={signedOut} />;
}

/** How long the stream may be down before the Shell says so: it drops for a moment whenever the server ends one. */
const CONNECTION_GRACE_MS = 3000;

const ENDED: Record<string, MessageKey> = { password: "session.endedPassword", disabled: "session.endedDisabled" };

function SignedIn({ api, session, onSessionChange, onSignedOut }: { api: ShellApi; session: Session; onSessionChange: (s: Session) => void; onSignedOut: (why?: MessageKey) => void }) {
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [host, setHost] = useState<GraftHost | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [dark, setDark] = useState(systemPrefersDark);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // The pushed events' stream down for a while, or the browser offline.
  const [streamLost, setStreamLost] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    addEventListener("online", up);
    addEventListener("offline", down);
    return () => {
      removeEventListener("online", up);
      removeEventListener("offline", down);
    };
  }, []);
  const [title, setTitle] = useState("");
  const index = useMemo(() => (catalog ? indexCatalog(catalog) : EMPTY_INDEX), [catalog]);
  const indexRef = useRef<CatalogIndex>(index);
  indexRef.current = index;

  const locale = uiLocale(prefs?.locale ?? session.user.locale ?? navigator.language);
  const t = useMemo(() => translator(locale), [locale]);
  const themePref = prefs?.theme ?? DEFAULT_PREFS.theme;
  const theme = resolveMode(themePref, dark);
  const themeTokens = shellTokens({ brandColor: session.tenant.brandColor, density: prefs?.density, fontScale: prefs?.fontScale });
  const tokensKey = JSON.stringify(themeTokens);
  const text = useCallback((v: Localized | undefined) => localize(v, locale), [locale]);

  const [dialogs] = useState(() => new DialogQueue());
  const [status] = useState(() => new AppStatusStore());
  const [widgets] = useState(() => new Map<string, WidgetFrame>());
  const [notifications] = useState(() => new NotificationStore(api));
  const [timing] = useState(() => new TimingStore());
  // Tokens for the apps' backends (rootstock.fetch), per calling app and target.
  const [tokens] = useState(() => new TokenCache((p) => api.rootstockToken(p)));
  const [router] = useState(() => createBrowserRouter(routes));
  const textRef = useRef(text);
  textRef.current = text;
  const appName = useCallback((appId: string) => text(indexRef.current.appPackage.get(appId)?.name) || appId, [text]);
  const appNameRef = useRef(appName);
  appNameRef.current = appName;

  const [broker] = useState(
    () =>
      new PermissionBroker({
        appPermissions: (a) => api.appPermissions(a),
        grant: (r) => api.grant(r),
        prompt: (p) => dialogs.show({ kind: "permission", appName: appNameRef.current(p.appId), prompt: p }),
        changed: (appId, change) => {
          tokens.invalidate(appId);
          localChanges.current.set(changeKey(appId, change), Date.now());
          hostRef.current?.emit(Perm.events.changed.name, change, { to: appId });
        },
        text: (v) => textRef.current(v),
      }),
  );
  const hostRef = useRef<GraftHost | null>(null);
  // app.navigateHost, answered by the Shell's navigation once the contracts are there (refused before).
  const navigateRef = useRef<ReturnType<typeof navigateRequestHandler> | null>(null);
  // Changes the broker made itself, so that the same change pushed back by the backend is not sent twice.
  const localChanges = useRef(new Map<string, number>());

  // Catalog and preferences.
  useEffect(() => {
    let live = true;
    // The catalog as soon as it is there: the apps' packages download while the preferences load.
    api.catalog().then(
      (c) => live && setCatalog(c),
      (e: unknown) => live && setFailure(e),
    );
    api.prefs().then(
      (p) => live && setPrefs(p),
      () => live && setPrefs(DEFAULT_PREFS),
    );
    return () => {
      live = false;
    };
  }, [api]);

  // The Graft host, once per session.
  useEffect(() => {
    let created: GraftHost | undefined;
    let live = true;
    createShellHost({
      index: () => indexRef.current,
      theme: { mode: theme, tokens: themeTokens },
      locale,
      user: session.user,
      onNavigateRequest: (req, caller) => navigateRef.current?.(req, caller) ?? false,
    }).then(
      (h) => {
        created = h;
        // Graft's debug handle (globalThis.__GRAFT__, the last host created), for the console and the end-to-end
        // tests: the live host, not one that StrictMode's second run disposed.
        const debug = globalThis as { __GRAFT__?: unknown };
        if (!live) {
          if (import.meta.env.DEV && debug.__GRAFT__ === h && hostRef.current) debug.__GRAFT__ = hostRef.current;
          return void h.dispose();
        }
        hostRef.current = h;
        if (import.meta.env.DEV) debug.__GRAFT__ = h;
        setHost(h);
      },
      (e: unknown) => live && setFailure(e),
    );
    return () => {
      live = false;
      hostRef.current = null;
      void created?.dispose();
    };
    // The host keeps up with theme, locale and user through setContext below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The Shell's contracts.
  useEffect(() => {
    if (!host) return;
    const audit = new AuditSink((entries) => api.audit(entries));
    const nav = {
      index: () => indexRef.current,
      navigate: (path: string, o: { replace?: boolean }) => void router.navigate(path, { replace: o.replace === true }),
      openTab: (path: string) => void window.open(path, "_blank", "noopener"),
    };
    navigateRef.current = navigateRequestHandler(nav);
    const off = exposeShellContracts(host, {
      ...nav,
      user: () => sessionRef.current.user,
      openPanel: (app, route, o) => void router.navigate(withPanel(router.state.location, app, route), { replace: o.replace === true }),
      closePanel: () => {
        const loc = router.state.location;
        if (panelOf(loc.search)) void router.navigate(withoutPanel(loc), { replace: true });
      },
      toast: (appId, o) => showToast(o, appNameRef.current(appId)),
      confirm: (appId, options) => dialogs.show({ kind: "confirm", appName: appNameRef.current(appId), options }),
      prompt: (appId, options) => dialogs.show({ kind: "prompt", appName: appNameRef.current(appId), options }),
      shortcut: (_appId, key) => shellShortcut(key, {
          closeAll: () => {
            setDrawerOpen(false);
            setPaletteOpen(false);
          },
          palette: () => setPaletteOpen(true),
        }),
      permissions: broker,
      audit: (e) => audit.add(e),
      widget: (instanceId) => widgets.get(instanceId),
    });
    const offProxy = exposeBackendProxy(host, { tokens, timing, request: (azp, permissions) => broker.request(azp, permissions) });
    return () => {
      navigateRef.current = null;
      off();
      offProxy();
      void audit.flush().then(() => audit.dispose());
    };
  }, [host, api, router, dialogs, broker, widgets, tokens, timing]);

  // What the backend pushes.
  const revisionRef = useRef(0);
  revisionRef.current = catalog?.revision ?? 0;
  const tRef = useRef(t);
  tRef.current = t;
  useEffect(() => {
    if (!host) return;
    const reloadCatalog = () => api.catalog().then(setCatalog, (e: unknown) => console.warn("bizsnap: the catalog could not be read", e));
    const reloadPrefs = () => api.prefs().then(setPrefs, (e: unknown) => console.warn("bizsnap: preferences could not be read", e));
    let lostTimer: ReturnType<typeof setTimeout> | undefined;
    let lost = false;
    const on = (e: ShellEvent) => {
      switch (e.type) {
        case "connection":
          clearTimeout(lostTimer);
          if (e.data.connected) {
            if (lost) toast.success(tRef.current("connection.back"));
            lost = false;
            setStreamLost(false);
          } else if (!lost) {
            lostTimer = setTimeout(() => {
              lost = true;
              setStreamLost(true);
            }, CONNECTION_GRACE_MS);
          }
          break;
        case "catalog.changed":
          if (e.data.revision !== revisionRef.current) void reloadCatalog();
          break;
        case "permissions.changed": {
          const { app, granted, revoked } = e.data;
          broker.invalidate(app);
          tokens.invalidate(app);
          const change = { granted: granted ?? [], revoked: revoked ?? [] };
          const key = changeKey(app, change);
          const mine = localChanges.current.get(key);
          localChanges.current.delete(key);
          if (mine === undefined || Date.now() - mine > 30_000) host.emit(Perm.events.changed.name, change, { to: app });
          break;
        }
        case "notification": {
          const n = checkedNotification(e.data, indexRef.current);
          const level = (e.data as { level?: unknown }).level;
          if (!n || !notifications.add(n, typeof level === "string" ? level : "info")) break;
          toast(n.title, {
            description: n.body ? appNameRef.current(n.appId) + " · " + n.body : appNameRef.current(n.appId),
            ...(n.path ? { action: { label: tRef.current("notify.open"), onClick: () => void router.navigate(n.path!) } } : {}),
          });
          host.emit(Notify.events.received.name, n, { to: n.appId });
          break;
        }
        case "prefs.changed":
          void reloadPrefs();
          break;
        case "session.ended":
          tokens.invalidate();
          onSignedOut(ENDED[e.data.reason] ?? "session.ended");
          break;
        case "resync":
          void notifications.load();
          broker.invalidate();
          tokens.invalidate();
          void reloadCatalog();
          void reloadPrefs();
          break;
      }
    };
    const off = api.events(on);
    void notifications.load();
    return () => {
      clearTimeout(lostTimer);
      off();
    };
  }, [host, api, broker, tokens, notifications, router, onSignedOut]);

  // CatalogSync: the app on screen first, then the rest.
  useEffect(() => {
    if (!host || !catalog) return;
    let live = true;
    const apps = catalog.packages.flatMap((p) => p.apps);
    for (const a of apps) if (status.get(a.appId) !== "ready") status.set(a.appId, "pending");
    const first = matchRoute(indexRef.current, location.pathname)?.app;
    const onAction = (a: SyncAction) => {
      if (!live) return;
      if (a.type === "failed") status.set(a.appId, "failed", a.error);
      else if (a.type !== "removed") status.set(a.appId, "ready");
    };
    (async () => {
      if (first) {
        await syncCatalog(host.apps, apps.filter((a) => a.appId === first), { onAction, keep: () => true, download: downloadPackage });
        // The rest once the app on screen has had its start.
        await new Promise<void>((r) => (typeof requestIdleCallback === "function" ? requestIdleCallback(() => r(), { timeout: 3000 }) : setTimeout(r, 500)));
        if (!live) return;
      }
      const actions = await syncCatalog(host.apps, apps, { onAction, download: downloadPackage });
      if (live && actions.some((a) => a.type === "failed")) toast.error(t("sync.failed"));
    })().catch((e: unknown) => live && toast.error(t("sync.failed"), { description: String(e) }));
    return () => {
      live = false;
    };
  }, [host, catalog, status, t]);

  // Theme: the Shell page and every app.
  useEffect(() => {
    const tokens = JSON.parse(tokensKey) as Record<string, string>;
    applyShellTheme(themePref, { mode: theme, tokens });
    host?.setContext({ theme: { mode: theme, tokens } });
  }, [host, themePref, theme, tokensKey]);
  useEffect(() => {
    if (themePref !== "system" || typeof matchMedia !== "function") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const on = () => setDark(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [themePref]);
  useEffect(() => {
    document.documentElement.lang = locale;
    host?.setContext({ locale });
  }, [host, locale]);
  const user = session.user;
  useEffect(() => {
    host?.setContext(userContext(user));
  }, [host, user]);

  // ⌘K / Ctrl+K on the Shell page; an app forwards it with bizsnap.ui.shortcut.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const updatePrefs = useCallback(
    (change: (p: Prefs) => Prefs) => {
      const next = change(prefsRef.current ?? DEFAULT_PREFS);
      prefsRef.current = next;
      setPrefs(next);
      api.savePrefs(next).catch((e: unknown) => toast.error(String(e)));
    },
    [api],
  );

  const updateUser = useCallback(
    async (patch: { name?: string; locale?: string; timeZone?: string }) => {
      const user = await api.updateMe(patch);
      onSessionChange({ ...sessionRef.current, user });
    },
    [api, onSessionChange],
  );

  const logout = useCallback(async () => {
    dialogs.clear();
    tokens.invalidate();
    await api.logout().catch(() => undefined);
    onSignedOut();
  }, [api, dialogs, tokens, onSignedOut]);

  if (failure) return <Splash error={failure instanceof ApiError ? failure.message : String(failure)} onRetry={() => location.reload()} />;
  if (!host || !catalog || !prefs) return <Splash />;

  const value: ShellContextValue = {
    api,
    session,
    host,
    index,
    prefs,
    updatePrefs,
    locale,
    t,
    text,
    theme,
    dialogs,
    broker,
    status,
    widgets,
    notifications,
    timing,
    appName,
    updateUser,
    logout,
    ui: { drawerOpen, setDrawerOpen, paletteOpen, setPaletteOpen, title, setTitle },
    connection: !online ? "offline" : streamLost ? "unreachable" : "online",
  };
  return (
    <ShellContext.Provider value={value}>
      <GraftHostProvider host={host}>
        <TooltipProvider delayDuration={300}>
          <RouterProvider router={router} />
          <HostDialogs />
          <Toaster theme={theme} />
        </TooltipProvider>
      </GraftHostProvider>
    </ShellContext.Provider>
  );
}

/** A toast for an app: resolves true when its action was pressed, false when it closed otherwise. */
function showToast(o: ToastOptions, appName: string): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: boolean) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    const show = o.level ? toast[o.level] : toast;
    show(o.title, {
      description: o.description ? appName + " · " + o.description : appName,
      duration: o.durationMs === 0 ? Infinity : (o.durationMs ?? 5000),
      ...(o.action ? { action: { label: o.action.label, onClick: () => finish(true) } } : {}),
      onDismiss: () => finish(false),
      onAutoClose: () => finish(false),
    });
  });
}

/** The Shell's global shortcuts, also when an app has the focus and forwards the key. */
function shellShortcut(key: ShortcutInfo, ui: { closeAll(): void; palette(): void }): boolean {
  if ((key.metaKey || key.ctrlKey) && key.key.toLowerCase() === "k") {
    ui.palette();
    return true;
  }
  if (key.key === "Escape") {
    ui.closeAll();
    return true;
  }
  return false;
}

function changeKey(appId: string, c: { granted: string[]; revoked: string[] }): string {
  return appId + " " + [...c.granted].sort().join(",") + " " + [...c.revoked].sort().join(",");
}

/** A pushed notification with what the Shell needs; its path only when it is a path of this Shell. */
function checkedNotification(n: NotificationInfo, index: CatalogIndex): NotificationInfo | undefined {
  if (!n || typeof n.id !== "string" || typeof n.title !== "string" || typeof n.appId !== "string") return undefined;
  const out: NotificationInfo = { id: n.id, title: n.title.slice(0, 200), appId: n.appId, createdAt: typeof n.createdAt === "string" ? n.createdAt : new Date().toISOString() };
  if (typeof n.body === "string" && n.body) out.body = n.body.slice(0, 2000);
  if (typeof n.path === "string") {
    try {
      out.path = resolveNavTarget(index, { path: n.path });
    } catch {
      // Not a Shell path: shown without a link.
    }
  }
  return out;
}
