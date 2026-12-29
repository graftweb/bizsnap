import { Button } from "@bizsnap/ui/components";
import type { AppInstance } from "@graftweb/host";
import { GraftApp, useHostHistoryAdapter } from "@graftweb/react/host";
import { XIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router";
import { AppFailed, AppSkeleton } from "../pages/BoundApp";
import { useAppStatus, useShell } from "../shell/context";
import { PANEL_ROUTE_PARAM, panelOf, withoutPanel } from "./panel";

/** The side panel the URL asks for: an app bound to its query parameter, over the right of the main area. */
export function SidePanel() {
  const { index } = useShell();
  const location = useLocation();
  const app = panelOf(location.search);
  // Only apps the user has a route of (what the catalog shows them).
  if (!app || !index.routes.some((r) => r.app === app)) return null;
  return <PanelFrame key={app} app={app} />;
}

function PanelFrame({ app }: { app: string }) {
  const { t, appName } = useShell();
  const location = useLocation();
  const navigate = useNavigate();
  const adapter = useHostHistoryAdapter({ location, navigationType: useNavigationType(), navigate });
  const { status, error } = useAppStatus(app);
  const name = appName(app);
  const [title, setTitle] = useState("");
  const close = useCallback(() => void navigate(withoutPanel(location), { replace: true }), [navigate, location]);
  const onReady = useCallback((inst: AppInstance) => {
    inst.on("title", (v: string) => setTitle(v));
  }, []);

  useEffect(() => {
    // Not while a dialog (the palette, a confirmation) is open: Esc is for that one.
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && !document.querySelector('[role="dialog"], [role="alertdialog"]') && close();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [close]);

  return (
    <aside
      className="fixed inset-0 z-50 flex flex-col bg-background md:absolute md:inset-y-0 md:right-0 md:left-auto md:z-30 md:w-[440px] md:border-l md:shadow-xl"
      aria-label={title || name}
      data-testid="side-panel"
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b pr-2 pl-4 pt-[env(safe-area-inset-top)] md:pt-0">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold" data-testid="side-panel-title">
            {title || name}
          </div>
          {title && <div className="truncate text-xs text-muted-foreground">{name}</div>}
        </div>
        <Button variant="ghost" size="icon" aria-label={t("panel.close")} onClick={close} data-testid="side-panel-close">
          <XIcon />
        </Button>
      </header>
      <div className="relative min-h-0 flex-1">
        {status === "pending" ? (
          <AppSkeleton label={t("app.loading")} />
        ) : status === "failed" ? (
          <AppFailed message={error} />
        ) : (
          <div className="absolute inset-0">
            <GraftApp
              appId={app}
              instanceId={"panel-" + app}
              keepAlive
              title={name}
              className="size-full"
              bind={{ param: PANEL_ROUTE_PARAM, adapter, title: false }}
              autoRestart={1}
              fallback={<AppSkeleton label={t("app.loading")} />}
              errorFallback={(e, retry) => <AppFailed message={(e as Error)?.message ?? String(e)} retry={retry} />}
              onReady={onReady}
            />
          </div>
        )}
      </div>
    </aside>
  );
}
