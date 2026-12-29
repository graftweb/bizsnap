import { useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Building2Icon, PlusIcon, TriangleAlertIcon } from "lucide-react";
import { Button, DataTable, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, EmptyState, FilterBar, Input, Label, Page, PageHeader, type DataColumn } from "@bizsnap/ui/components";
import { useApi, type Customer } from "../api";
import { useShell } from "../shell";
import { useT } from "../i18n";
import { useLoad } from "../use-load";

export function Component() {
  const t = useT();
  const api = useApi();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const customers = useLoad(() => api.customers(q), [api, q]);
  const [adding, setAdding] = useState(false);

  const columns: DataColumn<Customer>[] = [
    { id: "name", header: t.customer, cell: (c) => <span className="font-medium">{c.name}</span>, sortValue: (c) => c.name },
    { id: "city", header: t.city, cell: (c) => c.city ?? "—", sortValue: (c) => c.city, hideBelow: "md" },
    { id: "deals", header: t.deals, cell: (c) => c.deals, sortValue: (c) => c.deals, numeric: true, width: "6rem" },
    { id: "open", header: t.openAmount, cell: (c) => t.money(c.open_amount ?? 0), sortValue: (c) => c.open_amount, numeric: true, width: "10rem" },
  ];

  return (
    <Page>
      <PageHeader
        title={t.customers}
        description={t.customersDescription}
        actions={
          <Button onClick={() => setAdding(true)}>
            <PlusIcon aria-hidden />
            {t.newCustomer}
          </Button>
        }
      />
      <FilterBar search={q} onSearchChange={(v) => setParams(v ? { q: v } : {}, { replace: true })} searchPlaceholder={t.search} />
      <DataTable
        columns={columns}
        rows={customers.data ?? []}
        rowId={(c) => String(c.id)}
        loading={customers.loading && !customers.data}
        error={customers.error && <EmptyState size="compact" icon={<TriangleAlertIcon />} title={t.loadFailed} description={customers.error.message} action={<Button variant="outline" onClick={customers.reload}>{t.retry}</Button>} />}
        onRowClick={(c) => navigate("/customers/" + c.id)}
        empty={<EmptyState size="compact" icon={<Building2Icon />} title={t.noCustomers} />}
      />
      <NewCustomer open={adding} onOpenChange={setAdding} onCreated={(id) => navigate("/customers/" + id)} />
    </Page>
  );
}

function NewCustomer({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (id: number) => void }) {
  const t = useT();
  const api = useApi();
  const { ui } = useShell();
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const { id } = await api.addCustomer({ name, ...(city ? { city } : {}) });
      void ui.toast({ title: t.created, level: "success" });
      onOpenChange(false);
      onCreated(id);
    } catch (err) {
      void ui.toast({ title: t.error, description: String((err as Error).message), level: "error", durationMs: 0 });
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t.newCustomer}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="name">{t.customer} *</Label>
            <Input id="name" required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="city">{t.city}</Label>
            <Input id="city" maxLength={100} value={city} onChange={(e) => setCity(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t.cancel}
            </Button>
            <Button type="submit">{t.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
