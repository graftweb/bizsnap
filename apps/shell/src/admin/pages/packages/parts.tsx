import { StatusBadge, type Tone } from "@bizsnap/ui/components";
import type { InstallJob, InstallStatus } from "../../types";
import { useAdminT, type AdminKey } from "../../i18n";

const STATUS_TONE: Record<InstallStatus, Tone> = { installing: "info", installed: "success", upgrading: "info", failed: "destructive", uninstalling: "warning" };

export function InstallBadge({ status }: { status: InstallStatus }) {
  const t = useAdminT();
  return <StatusBadge tone={STATUS_TONE[status]}>{t(`pkg.status.${status}` as AdminKey)}</StatusBadge>;
}

const JOB_TONE: Record<InstallJob["status"], Tone> = { running: "info", succeeded: "success", failed: "destructive", compensated: "warning" };

export function JobBadge({ status }: { status: InstallJob["status"] }) {
  const t = useAdminT();
  return <StatusBadge tone={JOB_TONE[status]}>{t(`job.status.${status}` as AdminKey)}</StatusBadge>;
}

/** "<appId> <permission>": how install requests name one app's permission. */
export const qualified = (p: { appId: string; permission: string }) => `${p.appId} ${p.permission}`;

/** Compares two x.y.z versions (prereleases after their release's numbers only). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((x) => (/^\d+$/.test(x) ? Number(x) : x));
  const pb = b.split(/[.-]/).map((x) => (/^\d+$/.test(x) ? Number(x) : x));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === y) continue;
    if (x === undefined) return i >= 3 ? 1 : -1;
    if (y === undefined) return i >= 3 ? -1 : 1;
    if (typeof x === "number" && typeof y === "number") return x - y;
    return String(x) < String(y) ? -1 : 1;
  }
  return 0;
}

/** The admin page of a package (absolute: see AdminRoutes). */
export const packagePath = (id: string) => "/admin/packages/" + encodeURIComponent(id);
export const jobPath = (id: string, job: string) => packagePath(id) + "/jobs/" + encodeURIComponent(job);
