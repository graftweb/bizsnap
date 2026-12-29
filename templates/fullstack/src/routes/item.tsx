import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router";
import { ArrowLeftIcon, BellIcon, PencilIcon, SearchXIcon } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DataTable,
  DetailLayout,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  Label,
  Page,
  PageHeader,
  Skeleton,
  StatusBadge,
  type DataColumn,
} from "@bizsnap/ui/components";
import { ApiError, useApi, type Item, type Movement } from "../api";
import { useShell } from "../shell";
import { useT } from "../i18n";

export function Component() {
  const t = useT();
  const api = useApi();
  const { ui } = useShell();
  const navigate = useNavigate();
  const { sku = "" } = useParams();
  const [data, setData] = useState<{ item: Item; movements: Movement[] } | null | "missing">(null);
  const [adjusting, setAdjusting] = useState(false);

  const load = useCallback(
    () =>
      api.item(sku).then(setData, (e) => {
        if (e instanceof ApiError && e.status === 404) setData("missing");
        else void ui.toast({ title: t.loadFailed, description: String(e.message), level: "error", durationMs: 0 });
      }),
    [api, sku],
  );
  useEffect(() => void load(), [load]);

  // The backend notifies for the user, which needs the user's permission: the first time, the Shell asks.
  const requestRestock = async () => {
    try {
      await api.requestRestock(sku);
      void ui.toast({ title: t.restockRequested, level: "success" });
    } catch (e) {
      const title = e instanceof ApiError && e.code === "NO_OWNER" ? t.noOwner : t.error;
      void ui.toast({ title, level: "error", durationMs: 0 });
    }
  };

  if (data === "missing") {
    return (
      <Page>
        <EmptyState
          icon={<SearchXIcon />}
          title={t.notFound}
          action={
            <Button variant="outline" onClick={() => navigate("/")}>
              <ArrowLeftIcon aria-hidden />
              {t.back}
            </Button>
          }
        />
      </Page>
    );
  }

  const item = data?.item;
  const columns: DataColumn<Movement>[] = [
    { id: "at", header: t.at, cell: (m) => new Date(m.at).toLocaleString(t.locale), width: "12rem" },
    { id: "reason", header: t.reason, cell: (m) => m.reason },
    { id: "by", header: t.by, cell: (m) => m.user_id, hideBelow: "md" },
    { id: "delta", header: t.delta, cell: (m) => (m.delta > 0 ? "+" : "") + m.delta, numeric: true, width: "7rem" },
  ];

  return (
    <Page>
      <PageHeader
        title={item?.name ?? sku}
        documentTitle={(item?.name ?? sku) + " · " + t.inventory}
        breadcrumbs={[{ label: t.inventory, href: "/" }, { label: sku }]}
        renderLink={(c, children) => (
          <a href={c.href} onClick={(e) => (e.preventDefault(), navigate(c.href))} className="hover:text-foreground">
            {children}
          </a>
        )}
        status={item && item.on_hand < item.min_level ? <StatusBadge tone="warning">{t.low}</StatusBadge> : undefined}
        description={sku}
        actions={
          <>
            <Button variant="outline" onClick={requestRestock} disabled={!item}>
              <BellIcon aria-hidden />
              {t.requestRestock}
            </Button>
            <Button onClick={() => setAdjusting(true)} disabled={!item}>
              <PencilIcon aria-hidden />
              {t.adjust}
            </Button>
          </>
        }
      />
      <DetailLayout
        aside={
          <Card>
            <CardHeader>
              <CardTitle>{t.stock}</CardTitle>
            </CardHeader>
            <CardContent>
              {item ? (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                  <dt className="text-muted-foreground">{t.onHand}</dt>
                  <dd className="tabular">{item.on_hand}</dd>
                  <dt className="text-muted-foreground">{t.minLevel}</dt>
                  <dd className="tabular">{item.min_level}</dd>
                </dl>
              ) : (
                <Skeleton className="h-12" />
              )}
            </CardContent>
          </Card>
        }
      >
        <Card>
          <CardHeader>
            <CardTitle>{t.movements}</CardTitle>
          </CardHeader>
          <CardContent>
            <DataTable columns={columns} rows={data?.movements ?? []} rowId={(m) => m.at + m.reason + m.delta} loading={!data} empty={<EmptyState size="compact" title={t.noMovements} />} />
          </CardContent>
        </Card>
      </DetailLayout>
      {item && <AdjustDialog open={adjusting} onOpenChange={setAdjusting} item={item} onDone={load} />}
    </Page>
  );
}

function AdjustDialog({ open, onOpenChange, item, onDone }: { open: boolean; onOpenChange: (open: boolean) => void; item: Item; onDone: () => void }) {
  const t = useT();
  const api = useApi();
  const { ui } = useShell();
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.adjust(item.sku, Number(delta), reason);
      onOpenChange(false);
      setDelta("");
      setReason("");
      void ui.toast({ title: t.adjusted, level: "success" });
      onDone();
    } catch (err) {
      const title = err instanceof ApiError && err.code === "STOCK_SHORT" ? t.stockShort : t.error;
      void ui.toast({ title, description: err instanceof ApiError ? undefined : String(err), level: "error", durationMs: 0 });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t.adjust}</DialogTitle>
            <DialogDescription>{t.adjustHint}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="delta">{t.delta} *</Label>
            <Input id="delta" type="number" step={1} required value={delta} onChange={(e) => setDelta(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reason">{t.reason} *</Label>
            <Input id="reason" required maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t.cancel}
            </Button>
            <Button type="submit" disabled={busy || !Number.isInteger(Number(delta)) || Number(delta) === 0}>
              {t.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
