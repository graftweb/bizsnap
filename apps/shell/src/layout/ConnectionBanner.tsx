import { CloudOffIcon, WifiOffIcon } from "lucide-react";
import { useShell } from "../shell/context";

/** A line under the top bar while the Shell cannot reach the backend; apps that are loaded keep working. */
export function ConnectionBanner() {
  const { t, connection } = useShell();
  if (connection === "online") return null;
  const Icon = connection === "offline" ? WifiOffIcon : CloudOffIcon;
  return (
    <div className="flex shrink-0 items-center justify-center gap-2 border-b bg-muted px-4 py-1.5 text-xs text-muted-foreground" role="status" data-testid="connection-banner" data-state={connection}>
      <Icon className="size-3.5 shrink-0" />
      <span>{connection === "offline" ? t("connection.offline") : t("connection.unreachable")}</span>
    </div>
  );
}
