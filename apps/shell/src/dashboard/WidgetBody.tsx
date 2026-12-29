import type { AppInstance } from "@graftweb/host";
import { GraftApp } from "@graftweb/react/host";
import { Button, Skeleton } from "@bizsnap/ui/components";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { DashboardItem } from "../api/types";
import type { IndexedWidget } from "../catalog";
import { useAppStatus, useShell } from "../shell/context";

/** How long a widget out of view keeps running before it hibernates. */
const HIBERNATE_MS = 30_000;

/** Whether an element is in (or near) the viewport; true stays true for a while after it left. */
function useNearViewport(ref: RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver !== "function") return setNear(true);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const io = new IntersectionObserver(
      ([e]) => {
        clearTimeout(timer);
        if (e?.isIntersecting) setNear(true);
        else timer = setTimeout(() => setNear(false), HIBERNATE_MS);
      },
      { rootMargin: "200px 0px" },
    );
    io.observe(el);
    return () => {
      clearTimeout(timer);
      io.disconnect();
    };
  }, [ref]);
  return near;
}

export function widgetInstanceId(placement: string): string {
  return "widget-" + placement;
}

/**
 * The widget's app, mounted on its route with isolated history once the widget comes near the viewport; out of
 * view it hibernates (keepAlive), and comes back where it was.
 */
export function WidgetBody({ item, decl, onInstance }: { item: DashboardItem; decl: IndexedWidget; onInstance: (inst: AppInstance | null) => void }) {
  const { t } = useShell();
  const ref = useRef<HTMLDivElement>(null);
  const near = useNearViewport(ref);
  const { status, error } = useAppStatus(decl.app);
  useEffect(() => () => onInstance(null), [onInstance]);
  return (
    <div ref={ref} className="relative min-h-0 flex-1">
      {status === "failed" ? (
        <p className="p-4 text-xs text-muted-foreground" role="alert">
          {t("app.failed")}
          {error ? ": " + error : ""}
        </p>
      ) : status !== "ready" || !near ? (
        <WidgetSkeleton />
      ) : (
        <GraftApp
          appId={decl.app}
          instanceId={widgetInstanceId(item.placement)}
          keepAlive
          route={decl.route}
          history="isolated"
          params={{ widget: decl.id, placement: item.placement, config: (item.config ?? {}) as Record<string, never>, size: { columns: item.w, rows: item.h } }}
          className="size-full"
          fallback={<WidgetSkeleton />}
          autoRestart={1}
          errorFallback={(_e, retry) => (
            <div className="flex size-full flex-col items-center justify-center gap-2 p-4 text-xs text-muted-foreground" role="alert">
              {t("app.failed")}
              <Button size="sm" variant="outline" onClick={retry}>
                {t("common.retry")}
              </Button>
            </div>
          )}
          onReady={onInstance}
        />
      )}
    </div>
  );
}

function WidgetSkeleton() {
  return (
    <div className="absolute inset-0 space-y-3 p-4">
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-8 w-1/2" />
    </div>
  );
}
