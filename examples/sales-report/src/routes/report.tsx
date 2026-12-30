import { ExternalLinkIcon, TriangleAlertIcon } from "lucide-react";
import { useRemote } from "@graftweb/react/app";
import { Nav } from "@bizsnap/sdk";
import { Button, Card, CardContent, CardHeader, CardTitle, DataTable, EmptyState, Page, PageHeader, StatCard, type DataColumn } from "@bizsnap/ui/components";
import { ApiError, useApi, type Row } from "../api";
import { useT } from "../i18n";
import { useLoad } from "../use-load";

export function Component() {
  const t = useT();
  const api = useApi();
  const nav = useRemote("host", Nav);
  const summary = useLoad(() => api.summary(), [api]);
  const s = summary.data;
  const company = useLoad(() => api.company(), [api]).data;

  const columns = (label: string, open?: (r: Row) => void): DataColumn<Row>[] => [
    { id: "name", header: label, cell: (r) => <span className="font-medium">{r.name}</span>, sortValue: (r) => r.name },
    { id: "won", header: t.won, cell: (r) => r.won, sortValue: (r) => r.won, numeric: true, width: "5rem" },
    { id: "lost", header: t.lost, cell: (r) => r.lost, sortValue: (r) => r.lost, numeric: true, width: "5rem", hideBelow: "md" },
    { id: "open", header: t.open, cell: (r) => r.open, sortValue: (r) => r.open, numeric: true, width: "6rem", hideBelow: "md" },
    { id: "amount", header: t.wonAmount, cell: (r) => t.money(r.wonAmount), sortValue: (r) => r.wonAmount, numeric: true, width: "9rem" },
    ...(open
      ? [
          {
            id: "go",
            header: "",
            width: "3rem",
            cell: (r: Row) => (
              <Button size="icon-sm" variant="ghost" aria-label={t.openInCrm} onClick={() => open(r)}>
                <ExternalLinkIcon aria-hidden />
              </Button>
            ),
          },
        ]
      : []),
  ];

  // What happened and what to do, in the user's language; the code only for whoever looks into it.
  const describe = (e: Error) => {
    const code = e instanceof ApiError ? e.code : undefined;
    return (code === "CRM_UNAVAILABLE" ? t.crmUnavailable : t.tryAgain) + (code ? " " + t.errorCode + ": " + code : "");
  };

  if (summary.error) {
    return (
      <Page>
        <PageHeader title={t.report} />
        <EmptyState icon={<TriangleAlertIcon />} title={t.loadFailed} description={describe(summary.error)} action={<Button variant="outline" onClick={summary.reload}>{t.retry}</Button>} />
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader title={t.report} description={t.reportDescription} />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label={t.wonAmount} value={s ? t.money(s.total.wonAmount) : "…"} />
        <StatCard label={t.winRate} value={s ? t.percent(s.total.winRate) : "…"} hint={s ? t.wonDeals + " " + s.total.won + " · " + t.lost + " " + s.total.lost : undefined} />
        <StatCard label={t.openDeals} value={s ? String(s.total.open) : "…"} />
      </div>
      {company ? (
        <Card>
          <CardHeader>
            <CardTitle>{t.company}</CardTitle>
            <p className="text-sm text-muted-foreground">{t.companyDescription}</p>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-3">
            <StatCard label={t.wonAmount} value={t.money(company.wonAmount)} />
            <StatCard label={t.winRate} value={t.percent(company.winRate)} hint={t.wonDeals + " " + company.won + " · " + t.lost + " " + company.lost} />
            <StatCard label={t.openDeals} value={String(company.open)} />
          </CardContent>
        </Card>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t.byCustomer}</CardTitle>
          </CardHeader>
          <CardContent>
            {/* Another package's page: the Shell opens it (this app's frame cannot navigate the Shell). */}
            <DataTable columns={columns(t.customer, (r) => void nav.open({ app: "acme.crm.web", route: "/customers/" + r.key }))} rows={s?.byCustomer ?? []} rowId={(r) => r.key} loading={!s} empty={<EmptyState size="compact" title={t.empty} />} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t.byOwner}</CardTitle>
          </CardHeader>
          <CardContent>
            <DataTable columns={columns(t.owner)} rows={s?.byOwner ?? []} rowId={(r) => r.key} loading={!s} empty={<EmptyState size="compact" title={t.empty} />} />
          </CardContent>
        </Card>
      </div>
    </Page>
  );
}
