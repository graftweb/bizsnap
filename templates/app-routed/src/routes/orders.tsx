import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { PlusIcon, ReceiptTextIcon } from "lucide-react";
import {
  Button,
  DataTable,
  EmptyState,
  FilterBar,
  Page,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusBadge,
  type DataColumn,
  type Sort,
} from "@bizsnap/ui/components";
import { STATUS_TONE, listOrders, money, type Order, type OrderStatus } from "../data";
import { useT } from "../i18n";

const PAGE_SIZE = 20;

// The list page. Search, filter and page live in the URL: with the Shell's route binding, they survive reloads
// and can be shared as links.
export function Component() {
  const t = useT();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const search = params.get("q") ?? "";
  const status = (params.get("status") as OrderStatus | null) ?? undefined;
  const page = Number(params.get("page") ?? 0);
  const [sort, setSort] = useState<Sort | null>({ id: "date", desc: true });

  const set = (changes: Record<string, string | undefined>) =>
    setParams((p) => {
      for (const [k, v] of Object.entries(changes)) v ? p.set(k, v) : p.delete(k);
      if (!("page" in changes)) p.delete("page");
      return p;
    });

  const rows = useMemo(() => listOrders({ search, status }), [search, status]);

  const columns: DataColumn<Order>[] = [
    { id: "no", header: t.no, cell: (o) => <span className="font-medium">{o.no}</span>, sortValue: (o) => o.no, width: "8rem" },
    { id: "customer", header: t.customer, cell: (o) => o.customer, sortValue: (o) => o.customer },
    { id: "status", header: t.status, cell: (o) => <StatusBadge tone={STATUS_TONE[o.status]}>{t.statuses[o.status]}</StatusBadge>, sortValue: (o) => o.status },
    { id: "date", header: t.date, cell: (o) => o.date, sortValue: (o) => o.date, hideBelow: "md", width: "8rem" },
    { id: "total", header: t.total, cell: (o) => money(o.total, t.locale), sortValue: (o) => o.total, numeric: true, width: "9rem" },
  ];

  return (
    <Page>
      <PageHeader
        title={t.orders}
        description={t.ordersDescription}
        actions={
          <Button onClick={() => navigate("new")}>
            <PlusIcon aria-hidden />
            {t.newOrder}
          </Button>
        }
      />
      <FilterBar
        search={search}
        onSearchChange={(q) => set({ q: q || undefined })}
        searchPlaceholder={t.search}
        filters={
          <Select value={status ?? "all"} onValueChange={(v) => set({ status: v === "all" ? undefined : v })}>
            <SelectTrigger aria-label={t.status} className="min-w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.allStatuses}</SelectItem>
              {(Object.keys(t.statuses) as OrderStatus[]).map((s) => (
                <SelectItem key={s} value={s}>
                  {t.statuses[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
        active={status ? [{ id: "status", label: t.status + ": " + t.statuses[status] }] : []}
        onRemove={() => set({ status: undefined })}
      />
      <DataTable
        columns={columns}
        rows={rows}
        rowId={(o) => o.id}
        sort={sort}
        onSortChange={setSort}
        paging={{ page, pageSize: PAGE_SIZE, onPageChange: (p) => set({ page: p ? String(p) : undefined }) }}
        onRowClick={(o) => navigate(o.id)}
        empty={<EmptyState size="compact" icon={<ReceiptTextIcon />} title={t.noOrders} description={t.noOrdersHint} />}
        mobileCard={(o) => (
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{o.no}</span>
              <StatusBadge tone={STATUS_TONE[o.status]}>{t.statuses[o.status]}</StatusBadge>
            </div>
            <div className="flex items-center justify-between gap-2 text-muted-foreground">
              <span>{o.customer}</span>
              <span className="tabular">{money(o.total, t.locale)}</span>
            </div>
          </div>
        )}
      />
    </Page>
  );
}
