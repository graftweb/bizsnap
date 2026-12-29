import { Button, Skeleton } from "@bizsnap/ui/components";
import type { AppInstance } from "@graftweb/host";
import { GraftApp, useHostHistoryAdapter } from "@graftweb/react/host";
import { AlertTriangleIcon } from "lucide-react";
import { useCallback, useEffect } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router";
import { matchRoute, type IndexedRoute } from "../catalog";
import { PANEL_HOST_PARAMS } from "../layout/panel";
import { useAppStatus, useShell } from "../shell/context";
import { NotFound } from "./NotFound";

/** The main area for a path below a package route: its app, bound to the Shell's URL. */
export function BoundApp() {
  const { index } = useShell();
  const location = useLocation();
  const route = matchRoute(index, location.pathname);
  if (!route) return <NotFound />;
  // Another app, or the same app on another route path: a binding of its own.
  return <MountedApp key={route.app + " " + route.path} route={route} />;
}

function MountedApp({ route }: { route: IndexedRoute }) {
  const { t, appName, ui } = useShell();
  const adapter = useHostHistoryAdapter({
    location: useLocation(),
    navigationType: useNavigationType(),
    navigate: useNavigate(),
  });
  const { status, error } = useAppStatus(route.app);
  const name = appName(route.app);

  useEffect(() => {
    ui.setTitle(name);
    return () => ui.setTitle("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);
  const onReady = useCallback(
    (inst: AppInstance) => {
      inst.on("title", (title: string) => ui.setTitle(title || name));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [name],
  );

  if (status === "pending") return <AppSkeleton label={t("app.loading")} />;
  if (status === "failed") return <AppFailed message={error} />;
  // GraftApp sets position: relative on its root, so the absolute box is a wrapper.
  return (
    <div className="absolute inset-0">
      <GraftApp
        appId={route.app}
        keepAlive
        title={name}
        className="size-full"
        bind={{
          path: route.path,
          adapter,
          title: route.title !== false,
          ...(route.scope ? { scope: route.scope } : {}),
          // The side panel's parameter is the Shell's.
          hostParams: [...(route.hostParams ?? []), ...PANEL_HOST_PARAMS],
        }}
        autoRestart={1}
        fallback={<AppSkeleton label={t("app.loading")} />}
        errorFallback={(e, retry) => (
          <AppFailed
            message={(e as Error)?.message ?? String(e)}
            retry={retry}
          />
        )}
        onReady={onReady}
      />
    </div>
  );
}

export function AppSkeleton({ label }: { label: string }) {
  return (
    <div
      className="absolute inset-0 space-y-4 bg-background p-6"
      role="status"
      aria-label={label}
    >
      <Skeleton className="h-7 w-48" />
      <Skeleton className="h-4 w-full max-w-xl" />
      <Skeleton className="h-4 w-full max-w-lg" />
      <Skeleton className="h-40 w-full max-w-3xl" />
    </div>
  );
}

export function AppFailed({
  message,
  retry,
}: {
  message?: string | undefined;
  retry?: () => void;
}) {
  const { t } = useShell();
  return (
    <div
      className="absolute inset-0 flex items-center justify-center p-6"
      role="alert"
    >
      <div className="max-w-md text-center">
        <AlertTriangleIcon className="mx-auto mb-3 size-8 text-muted-foreground" />
        <p className="font-medium">{t("app.failed")}</p>
        {message && (
          <p className="mt-2 text-sm break-words text-muted-foreground">
            {message}
          </p>
        )}
        {retry && (
          <Button variant="outline" className="mt-4" onClick={retry}>
            {t("common.retry")}
          </Button>
        )}
      </div>
    </div>
  );
}
