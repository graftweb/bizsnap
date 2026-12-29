import { Link, useRouteError } from "react-router";
import { Button } from "../components/ui/button";
import { useShell } from "../shell/context";

export function NotFound() {
  const { t } = useShell();
  return (
    <div className="absolute inset-0 flex items-center justify-center p-6">
      <div className="max-w-md text-center">
        <p className="text-4xl font-semibold text-muted-foreground">404</p>
        <p className="mt-3 font-medium">{t("app.notFound")}</p>
        <p className="mt-1 text-sm text-muted-foreground">{t("app.notFoundHint")}</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/">{t("app.back")}</Link>
        </Button>
      </div>
    </div>
  );
}

export function RouteError() {
  const error = useRouteError();
  return (
    <div className="flex h-full items-center justify-center p-6" role="alert">
      <pre className="max-w-xl text-sm whitespace-pre-wrap text-muted-foreground">{error instanceof Error ? error.message : String(error)}</pre>
    </div>
  );
}
