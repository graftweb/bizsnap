import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { ArrowLeftIcon, CheckIcon, ExternalLinkIcon, SearchXIcon, Trash2Icon } from "lucide-react";
import { Button, Card, CardContent, CardHeader, CardTitle, DetailLayout, EmptyState, Page, PageHeader, StatusBadge } from "@bizsnap/ui/components";
import { STATUS_TONE, deleteOrder, getOrder, money, updateOrder } from "../data";
import { useShell } from "../shell";
import { useT } from "../i18n";

export function Component() {
  const t = useT();
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { nav, ui } = useShell();
  const [order, setOrder] = useState(() => getOrder(id));

  if (!order) {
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

  const approve = async () => {
    updateOrder(order.id, { status: "approved" });
    setOrder(getOrder(order.id));
    await ui.toast({ title: t.approved, level: "success" });
  };

  // A destructive action asks first. The Shell's confirm covers the whole page; an AlertDialog of the app's own
  // would cover only the app's area, which is fine too for actions that stay within the app.
  const remove = async () => {
    if (!(await ui.confirm.with({ timeoutMs: 0 })({ title: t.deleteTitle, description: t.deleteDescription, confirmLabel: t.delete, destructive: true }))) return;
    deleteOrder(order.id);
    void ui.toast({ title: t.deleted, level: "success" });
    navigate("/", { replace: true });
  };

  return (
    <Page>
      <PageHeader
        title={order.no}
        documentTitle={order.no + " · " + t.orders}
        breadcrumbs={[{ label: t.orders, href: "/" }, { label: order.no }]}
        renderLink={(c, children) => (
          <a href={c.href} onClick={(e) => (e.preventDefault(), navigate(c.href))} className="hover:text-foreground">
            {children}
          </a>
        )}
        status={<StatusBadge tone={STATUS_TONE[order.status]}>{t.statuses[order.status]}</StatusBadge>}
        description={order.customer + " · " + order.date}
        actions={
          <>
            <Button variant="outline" onClick={remove}>
              <Trash2Icon aria-hidden />
              {t.delete}
            </Button>
            {order.status === "pending" && (
              <Button onClick={approve}>
                <CheckIcon aria-hidden />
                {t.approve}
              </Button>
            )}
          </>
        }
      />
      <DetailLayout
        aside={
          <Card>
            <CardHeader>
              <CardTitle>{t.details}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
                <dt className="text-muted-foreground">{t.customer}</dt>
                <dd>{order.customer}</dd>
                <dt className="text-muted-foreground">{t.date}</dt>
                <dd className="tabular">{order.date}</dd>
                <dt className="text-muted-foreground">{t.total}</dt>
                <dd className="tabular">{money(order.total, t.locale)}</dd>
              </dl>
              {/* Another app's page: only the Shell can navigate there (the app's frame cannot). */}
              <Button variant="outline" size="sm" onClick={() => void nav.open({ path: "/crm/customers/" + order.customerId })}>
                <ExternalLinkIcon aria-hidden />
                {t.viewCustomer}
              </Button>
            </CardContent>
          </Card>
        }
      >
        <Card>
          <CardHeader>
            <CardTitle>{t.lines}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">{order.note ?? "—"}</CardContent>
        </Card>
      </DetailLayout>
    </Page>
  );
}
