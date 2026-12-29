import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { Button, DataTable, EmptyState, type DataColumn } from "@bizsnap/ui/components";
import { ApiError } from "../../../api/http";
import { useShell } from "../../../shell/context";
import { useAdminApi } from "../../context";
import { useAdminT } from "../../i18n";
import { LoadError } from "../../parts";
import type { PackageSummary } from "../../types";
import { useData } from "../../use-data";
import { InstallBadge, packagePath } from "./parts";

export function PackagesListPage() {
  const api = useAdminApi();
  const t = useAdminT();
  const { text } = useShell();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const list = useData(() => api.packages.list(), [api]);

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const r = await api.packages.upload(await file.arrayBuffer());
      navigate(`${packagePath(r.id)}/install?version=${encodeURIComponent(r.version)}`, { state: { plan: r.plan } });
    } catch (e) {
      const issues = e instanceof ApiError ? (e.detail?.issues as { path: string; message: string }[] | undefined) : undefined;
      toast.error(e instanceof Error ? e.message : String(e), issues?.length ? { description: issues.slice(0, 5).map((i) => `${i.path}: ${i.message}`).join("\n") } : undefined);
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  };

  const columns: DataColumn<PackageSummary>[] = [
    {
      id: "name",
      header: t("pkg.name"),
      cell: (p) => (
        <div className="flex items-center gap-3">
          {p.iconUrl ? <img src={p.iconUrl} alt="" className="size-8 rounded-md" /> : <div className="size-8 rounded-md bg-muted" />}
          <div className="min-w-0">
            <div className="truncate font-medium">{text(p.name)}</div>
            <div className="truncate text-xs text-muted-foreground">{p.id}</div>
          </div>
        </div>
      ),
      sortValue: (p) => text(p.name),
    },
    { id: "installed", header: t("pkg.installed"), cell: (p) => (p.installed ? <span className="inline-flex items-center gap-2">{p.installed.version} <InstallBadge status={p.installed.status} /></span> : <span className="text-muted-foreground">{t("pkg.notInstalled")}</span>) },
    { id: "versions", header: t("pkg.versions"), cell: (p) => p.versions.join(", "), hideBelow: "md" },
  ];

  const actions = (
    <>
      <input ref={input} type="file" accept=".bizsnap,application/zip" className="hidden" data-testid="package-file" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
      <Button onClick={() => input.current?.click()} disabled={uploading}>
        {uploading ? t("pkg.uploading") : t("pkg.upload")}
      </Button>
    </>
  );

  return (
    <div className="space-y-4">
      <div className="flex justify-end">{actions}</div>
      <DataTable
        columns={columns}
        rows={list.data ?? []}
        rowId={(p) => p.id}
        loading={list.loading}
        error={list.error ? <LoadError error={list.error} onRetry={list.reload} /> : undefined}
        empty={<EmptyState title={t("pkg.empty")} description={t("pkg.emptyHint")} />}
        onRowClick={(p) => navigate(packagePath(p.id))}
      />
    </div>
  );
}
