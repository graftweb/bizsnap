import { EmptyState } from "@bizsnap/ui/components";
import { useAdminT } from "../i18n";

export function SoonPage() {
  return <EmptyState title={useAdminT()("soon")} />;
}
