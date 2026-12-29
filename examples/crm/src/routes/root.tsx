import { NavLink, Outlet, isRouteErrorResponse, useRouteError } from "react-router";
import { EmptyState, Page, cn } from "@bizsnap/ui/components";
import { TriangleAlertIcon } from "lucide-react";
import { useT } from "../i18n";

// The app's own navigation, between its sections. The Shell draws the top bar, the sidebar and the bottom navigation.
export function Root() {
  const t = useT();
  const link = ({ isActive }: { isActive: boolean }) =>
    cn("rounded-md px-3 py-1.5 text-sm font-medium transition-colors", isActive ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:text-foreground");
  return (
    <>
      <nav aria-label="CRM" className="flex gap-1 border-b px-(--bs-page-padding) py-2">
        <NavLink to="/" end className={link}>
          {t.deals}
        </NavLink>
        <NavLink to="/customers" className={link}>
          {t.customers}
        </NavLink>
      </nav>
      <Outlet />
    </>
  );
}

export function RouteError() {
  const error = useRouteError();
  const t = useT();
  const detail = isRouteErrorResponse(error) ? error.status + " " + error.statusText : error instanceof Error ? error.message : String(error);
  return (
    <Page>
      <EmptyState icon={<TriangleAlertIcon />} title={t.error} description={detail} />
    </Page>
  );
}
