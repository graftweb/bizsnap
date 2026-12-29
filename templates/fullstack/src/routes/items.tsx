import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { PackageIcon, TriangleAlertIcon } from "lucide-react";
import { Button, DataTable, EmptyState, FilterBar, Page, PageHeader, StatusBadge, type DataColumn } from "@bizsnap/ui/components";
import { useApi, type Item } from "../api";
import { useT } from "../i18n";

// The list page. The search lives in the URL: with the Shell's route binding it survives reloads and can be shared.
export function Component() {
  const t = useT();
  const api = useApi();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const search = params.get("q") ?? "";
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setFailed(null);
    // A short pause while typing, so that each key press is not a request.
    const timer = setTimeout(() => {
      api.items(search).then(
        (r) => current && setItems(r),
        (e: Error) => current && setFailed(e.message),
      );
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [api, search, attempt]);

  const columns: DataColumn<Item>[] = [
    { id: "sku", header: t.sku, cell: (i) => <span className="font-medium">{i.sku}</span>, sortValue: (i) => i.sku, width: "9rem" },
    { id: "name", header: t.name, cell: (i) => i.name, sortValue: (i) => i.name },
    { id: "state", header: "", cell: (i) => (i.on_hand < i.min_level ? <StatusBadge tone="warning">{t.low}</StatusBadge> : null), width: "6rem", hideBelow: "md" },
    { id: "min", header: t.minLevel, cell: (i) => i.min_level, sortValue: (i) => i.min_level, numeric: true, width: "7rem", hideBelow: "md" },
    { id: "onHand", header: t.onHand, cell: (i) => i.on_hand, sortValue: (i) => i.on_hand, numeric: true, width: "7rem" },
  ];

  return (
    <Page>
      <PageHeader title={t.inventory} description={t.inventoryDescription} />
      <FilterBar search={search} onSearchChange={(q) => setParams(q ? { q } : {}, { replace: true })} searchPlaceholder={t.search} />
      <DataTable
        columns={columns}
        rows={items ?? []}
        rowId={(i) => i.sku}
        loading={items === null && !failed}
        error={
          failed && (
            <EmptyState
              size="compact"
              icon={<TriangleAlertIcon />}
              title={t.loadFailed}
              description={failed}
              action={
                <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>
                  {t.retry}
                </Button>
              }
            />
          )
        }
        onRowClick={(i) => navigate(encodeURIComponent(i.sku))}
        empty={<EmptyState size="compact" icon={<PackageIcon />} title={t.noItems} description={t.noItemsHint} />}
        mobileCard={(i) => (
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-col">
              <span className="font-medium">{i.name}</span>
              <span className="text-muted-foreground">{i.sku}</span>
            </div>
            <span className="tabular">{i.on_hand}</span>
          </div>
        )}
      />
    </Page>
  );
}
