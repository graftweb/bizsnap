import { LayoutDashboardIcon } from "lucide-react";
import { Link } from "react-router";
import { Page } from "../layout/AppLayout";
import { Button } from "../components/ui/button";
import { useShell } from "../shell/context";

/** The dashboard. Its grid and editor are the next step; for now it says what is there. */
export function DashboardPage() {
  const { t } = useShell();
  return (
    <Page title={t("dashboard.title")}>
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed p-12 text-center">
        <LayoutDashboardIcon className="mb-3 size-8 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">{t("dashboard.empty")}</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/apps">{t("nav.apps")}</Link>
        </Button>
      </div>
    </Page>
  );
}
