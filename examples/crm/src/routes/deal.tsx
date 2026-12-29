import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeftIcon, SearchXIcon } from "lucide-react";
import { Button, Card, CardContent, CardHeader, CardTitle, DetailLayout, EmptyState, Page, PageHeader, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, StatusBadge } from "@bizsnap/ui/components";
import { ApiError, STAGES, useApi, type Stage } from "../api";
import { useShell } from "../shell";
import { STAGE_TONE, useT } from "../i18n";
import { useLoad } from "../use-load";

export function Component() {
  const t = useT();
  const api = useApi();
  const { ui } = useShell();
  const navigate = useNavigate();
  const { id = "" } = useParams();
  const deal = useLoad(() => api.deal(id), [api, id]);
  const [next, setNext] = useState<Stage | "">("");
  const [busy, setBusy] = useState(false);

  if (deal.error instanceof ApiError && deal.error.status === 404) {
    return (
      <Page>
        <EmptyState icon={<SearchXIcon />} title={t.notFound} action={<Button variant="outline" onClick={() => navigate("/")}><ArrowLeftIcon aria-hidden />{t.back}</Button>} />
      </Page>
    );
  }
  const d = deal.data;

  // The revision the page shows goes with the move: a move by someone else meanwhile is not overwritten.
  const move = async () => {
    if (!d || !next) return;
    setBusy(true);
    try {
      await api.move(d.id, next, d.revision);
      void ui.toast({ title: t.moved, level: "success" });
    } catch (e) {
      void ui.toast(e instanceof ApiError && e.code === "STALE" ? { title: t.stale, level: "warning" } : { title: t.error, description: String((e as Error).message), level: "error", durationMs: 0 });
    } finally {
      setBusy(false);
      setNext("");
      deal.reload();
    }
  };

  return (
    <Page>
      <PageHeader
        title={d?.title ?? "…"}
        documentTitle={d ? d.title + " · " + t.deals : false}
        breadcrumbs={[{ label: t.deals, href: "/" }, { label: d?.title ?? "…" }]}
        renderLink={(c, children) => (
          <Link to={c.href} className="hover:text-foreground">
            {children}
          </Link>
        )}
        status={d && <StatusBadge tone={STAGE_TONE[d.stage]}>{t.stages[d.stage]}</StatusBadge>}
        description={d && <Link to={"/customers/" + d.customer_id} className="underline-offset-4 hover:underline">{d.customer}</Link>}
        actions={
          d && (
            <div className="flex gap-2">
              <Select value={next} onValueChange={(v) => setNext(v as Stage)}>
                <SelectTrigger aria-label={t.stage} className="min-w-32">
                  <SelectValue placeholder={t.stage} />
                </SelectTrigger>
                <SelectContent>
                  {STAGES.filter((s) => s !== d.stage).map((s) => (
                    <SelectItem key={s} value={s}>
                      {t.stages[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button onClick={move} disabled={!next || busy}>
                {t.move}
              </Button>
            </div>
          )
        }
      />
      <DetailLayout
        aside={
          <Card>
            <CardHeader>
              <CardTitle>{t.basics}</CardTitle>
            </CardHeader>
            <CardContent>
              {d ? (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                  <dt className="text-muted-foreground">{t.amount}</dt>
                  <dd className="tabular">{t.money(d.amount)}</dd>
                  <dt className="text-muted-foreground">{t.owner}</dt>
                  <dd>{d.owner_name}</dd>
                  <dt className="text-muted-foreground">{t.updated}</dt>
                  <dd>{t.date(d.updated_at)}</dd>
                </dl>
              ) : (
                <Skeleton className="h-16" />
              )}
            </CardContent>
          </Card>
        }
      >
        <Card>
          <CardHeader>
            <CardTitle>{t.stage}</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="flex flex-wrap gap-2">
              {STAGES.map((s) => (
                <li key={s}>
                  <StatusBadge tone={d?.stage === s ? STAGE_TONE[s] : "neutral"} className={d?.stage === s ? "" : "opacity-50"}>
                    {t.stages[s]}
                  </StatusBadge>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      </DetailLayout>
    </Page>
  );
}
