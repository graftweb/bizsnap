import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeftIcon, PlusIcon, SearchXIcon } from "lucide-react";
import { Button, Card, CardContent, CardHeader, CardTitle, DataTable, EmptyState, Page, PageHeader, StatusBadge, type DataColumn } from "@bizsnap/ui/components";
import { ApiError, useApi, type Deal } from "../api";
import { STAGE_TONE, useT } from "../i18n";
import { useLoad } from "../use-load";

// Other apps open a customer with the Shell path /crm/customers/<id> (Nav.open), which is this route.
export function Component() {
  const t = useT();
  const api = useApi();
  const navigate = useNavigate();
  const { id = "" } = useParams();
  const data = useLoad(() => api.customer(id), [api, id]);

  if (data.error instanceof ApiError && data.error.status === 404) {
    return (
      <Page>
        <EmptyState icon={<SearchXIcon />} title={t.notFound} action={<Button variant="outline" onClick={() => navigate("/customers")}><ArrowLeftIcon aria-hidden />{t.back}</Button>} />
      </Page>
    );
  }
  const c = data.data?.customer;
  const columns: DataColumn<Deal>[] = [
    { id: "title", header: t.title, cell: (d) => <span className="font-medium">{d.title}</span> },
    { id: "stage", header: t.stage, cell: (d) => <StatusBadge tone={STAGE_TONE[d.stage]}>{t.stages[d.stage]}</StatusBadge>, width: "7rem" },
    { id: "amount", header: t.amount, cell: (d) => t.money(d.amount), numeric: true, width: "9rem" },
  ];

  return (
    <Page>
      <PageHeader
        title={c?.name ?? "…"}
        documentTitle={c ? c.name + " · " + t.customers : false}
        breadcrumbs={[{ label: t.customers, href: "/customers" }, { label: c?.name ?? "…" }]}
        renderLink={(l, children) => (
          <Link to={l.href} className="hover:text-foreground">
            {children}
          </Link>
        )}
        description={c?.city ?? undefined}
        actions={
          <Button onClick={() => navigate("/deals/new?customer=" + id)}>
            <PlusIcon aria-hidden />
            {t.newDeal}
          </Button>
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>{t.deals}</CardTitle>
        </CardHeader>
        <CardContent>
          <DataTable columns={columns} rows={data.data?.deals ?? []} rowId={(d) => String(d.id)} loading={data.loading && !data.data} onRowClick={(d) => navigate("/deals/" + d.id)} empty={<EmptyState size="compact" title={t.noDeals} />} />
        </CardContent>
      </Card>
    </Page>
  );
}
