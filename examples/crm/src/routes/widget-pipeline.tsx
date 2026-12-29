import { useEffect } from "react";
import { useRemote } from "@graftweb/react/app";
import { Nav, Widget } from "@bizsnap/sdk";
import { Button, EmptyState, Skeleton } from "@bizsnap/ui/components";
import { TriangleAlertIcon } from "lucide-react";
import { useApi } from "../api";
import { useT } from "../i18n";
import { useLoad } from "../use-load";

const OPEN = ["lead", "qualified", "proposal"] as const;

// The dashboard widget. The Shell draws its frame (title, menu); this is only the body, which adapts to its
// size with container queries, and scrolls when the content is taller.
export function Component() {
  const t = useT();
  const api = useApi();
  const nav = useRemote("host", Nav);
  const widget = useRemote("host", Widget);
  const pipeline = useLoad(() => api.pipeline(), [api]);
  const open = (pipeline.data ?? []).filter((s) => (OPEN as readonly string[]).includes(s.stage));
  const count = open.reduce((n, s) => n + s.deals, 0);
  const max = Math.max(1, ...open.map((s) => s.amount));

  // The number of open deals on the frame. Refresh at most every minute while the widget is visible.
  useEffect(() => {
    if (pipeline.data) void widget.setBadge(count ? String(count) : null).catch(() => {});
  }, [widget, pipeline.data, count]);
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && pipeline.reload(), 60_000);
    return () => clearInterval(timer);
  }, []);

  if (pipeline.error) {
    return <EmptyState size="compact" icon={<TriangleAlertIcon />} title={t.loadFailed} action={<Button size="sm" variant="outline" onClick={pipeline.reload}>{t.retry}</Button>} className="h-full" />;
  }
  if (!pipeline.data) return <Skeleton className="m-4 h-[calc(100%-2rem)]" />;

  return (
    <div className="@container flex h-full flex-col gap-3 overflow-y-auto p-4">
      <div className="flex items-baseline gap-2">
        <span className="text-2xl font-semibold tabular">{t.money(open.reduce((n, s) => n + s.amount, 0))}</span>
        <span className="text-sm text-muted-foreground">
          {count} {t.pipelineOpen}
        </span>
      </div>
      <ul className="flex flex-col gap-2">
        {open.map((s) => (
          <li key={s.stage}>
            {/* Into the app's list, filtered: a Shell path, since the widget's frame cannot navigate the Shell. */}
            <button type="button" className="flex w-full flex-col gap-1 rounded-md text-left hover:bg-accent/50" onClick={() => void nav.open({ path: "/crm?stage=" + s.stage })}>
              <span className="flex justify-between gap-2 text-sm">
                <span>{t.stages[s.stage]}</span>
                <span className="tabular text-muted-foreground">
                  {s.deals} · {t.money(s.amount)}
                </span>
              </span>
              <span className="h-1.5 rounded-full bg-muted">
                <span className="block h-full rounded-full bg-primary" style={{ width: (100 * s.amount) / max + "%" }} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
