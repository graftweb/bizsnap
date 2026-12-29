import { useRemote } from "@graftweb/react/app";
import { Nav } from "@bizsnap/sdk";
import { Button, EmptyState, Skeleton } from "@bizsnap/ui/components";
import { TriangleAlertIcon } from "lucide-react";
import { useApi } from "../api";
import { useT } from "../i18n";
import { useLoad } from "../use-load";

// The win rate on a dashboard: the body only; the Shell draws the frame and its title.
export function Component() {
  const t = useT();
  const api = useApi();
  const nav = useRemote("host", Nav);
  const summary = useLoad(() => api.summary(), [api]);

  if (summary.error) {
    return <EmptyState size="compact" icon={<TriangleAlertIcon />} title={t.loadFailed} action={<Button size="sm" variant="outline" onClick={summary.reload}>{t.retry}</Button>} className="h-full" />;
  }
  if (!summary.data) return <Skeleton className="m-4 h-[calc(100%-2rem)]" />;
  const { total } = summary.data;
  return (
    <button type="button" onClick={() => void nav.open({ path: "/sales-report" })} className="@container flex h-full w-full flex-col justify-center gap-1 p-4 text-left hover:bg-accent/40">
      <span className="text-3xl font-semibold tabular">{t.percent(total.winRate)}</span>
      <span className="text-sm text-muted-foreground">
        {t.won} {total.won} · {t.lost} {total.lost}
      </span>
      <span className="hidden text-sm text-muted-foreground @[14rem]:block">{t.money(total.wonAmount)}</span>
    </button>
  );
}
