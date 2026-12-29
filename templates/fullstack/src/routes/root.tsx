import { Outlet, isRouteErrorResponse, useRouteError } from "react-router";
import { EmptyState, Page } from "@bizsnap/ui/components";
import { TriangleAlertIcon } from "lucide-react";
import { useT } from "../i18n";

// The app draws only its content: the Shell draws the top bar, the sidebar and the bottom navigation.
export function Root() {
  return <Outlet />;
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
