import { isRouteErrorResponse, useRouteError } from "react-router";
import { EmptyState, Page } from "@bizsnap/ui/components";
import { TriangleAlertIcon } from "lucide-react";
import { useT } from "../i18n";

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
