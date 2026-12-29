import { useNavigate, useSearchParams } from "react-router";
import { BriefcaseIcon, PlusIcon, TriangleAlertIcon } from "lucide-react";
import { Button, DataTable, EmptyState, FilterBar, Page, PageHeader, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, StatusBadge, type DataColumn } from "@bizsnap/ui/components";
import { STAGES, useApi, type Deal, type Stage } from "../api";
import { STAGE_TONE, useT } from "../i18n";
import { useLoad } from "../use-load";

// Search and stage live in the URL: the widget links here with ?stage=…, and links can be shared.
export function Component() {
  const t = useT();
  const api = useApi();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const stage = (params.get("stage") as Stage | null) ?? undefined;
  const deals = useLoad(() => api.deals({ q, stage }), [api, q, stage]);
  const set = (k: string, v?: string) =>
    setParams(
      (p) => {
        v ? p.set(k, v) : p.delete(k);
        return p;
      },
      { replace: k === "q" },
    );

  const columns: DataColumn<Deal>[] = [
    { id: "title", header: t.title, cell: (d) => <span className="font-medium">{d.title}</span>, sortValue: (d) => d.title },
    { id: "customer", header: t.customer, cell: (d) => d.customer, sortValue: (d) => d.customer },
    { id: "stage", header: t.stage, cell: (d) => <StatusBadge tone={STAGE_TONE[d.stage]}>{t.stages[d.stage]}</StatusBadge>, sortValue: (d) => STAGES.indexOf(d.stage), width: "7rem" },
    { id: "owner", header: t.owner, cell: (d) => d.owner_name, sortValue: (d) => d.owner_name, hideBelow: "md" },
    { id: "updated", header: t.updated, cell: (d) => t.date(d.updated_at), sortValue: (d) => d.updated_at, hideBelow: "lg", width: "9rem" },
    { id: "amount", header: t.amount, cell: (d) => t.money(d.amount), sortValue: (d) => d.amount, numeric: true, width: "9rem" },
  ];

  return (
    <Page>
      <PageHeader
        title={t.deals}
        description={t.dealsDescription}
        actions={
          <Button onClick={() => navigate("/deals/new")}>
            <PlusIcon aria-hidden />
            {t.newDeal}
          </Button>
        }
      />
      <FilterBar
        search={q}
        onSearchChange={(v) => set("q", v || undefined)}
        searchPlaceholder={t.search}
        filters={
          <Select value={stage ?? "all"} onValueChange={(v) => set("stage", v === "all" ? undefined : v)}>
            <SelectTrigger aria-label={t.stage} className="min-w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.allStages}</SelectItem>
              {STAGES.map((s) => (
                <SelectItem key={s} value={s}>
                  {t.stages[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
        active={stage ? [{ id: "stage", label: t.stage + ": " + t.stages[stage] }] : []}
        onRemove={() => set("stage")}
      />
      <DataTable
        columns={columns}
        rows={deals.data ?? []}
        rowId={(d) => String(d.id)}
        loading={deals.loading && !deals.data}
        error={deals.error && <EmptyState size="compact" icon={<TriangleAlertIcon />} title={t.loadFailed} description={deals.error.message} action={<Button variant="outline" onClick={deals.reload}>{t.retry}</Button>} />}
        onRowClick={(d) => navigate("/deals/" + d.id)}
        empty={<EmptyState size="compact" icon={<BriefcaseIcon />} title={t.noDeals} description={t.noDealsHint} />}
        mobileCard={(d) => (
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{d.title}</span>
              <StatusBadge tone={STAGE_TONE[d.stage]}>{t.stages[d.stage]}</StatusBadge>
            </div>
            <div className="flex items-center justify-between gap-2 text-muted-foreground">
              <span>{d.customer}</span>
              <span className="tabular">{t.money(d.amount)}</span>
            </div>
          </div>
        )}
      />
    </Page>
  );
}
