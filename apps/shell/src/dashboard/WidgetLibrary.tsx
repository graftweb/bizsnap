import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Input } from "@bizsnap/ui/components";
import { PlusIcon, SearchIcon } from "lucide-react";
import { useMemo, useState } from "react";
import type { IndexedWidget } from "../catalog";
import { AppIcon } from "../layout/AppIcon";
import { useShell } from "../shell/context";

/** The widgets the user may add: the catalog has already left out those their roles do not allow. */
export function WidgetLibrary({ open, onOpenChange, onAdd }: { open: boolean; onOpenChange(open: boolean): void; onAdd(w: IndexedWidget): void }) {
  const { t, text, index } = useShell();
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return index.widgets.filter((w) => !needle || [text(w.title), text(w.description), text(index.packages.get(w.package)?.name)].some((s) => s.toLowerCase().includes(needle)));
  }, [q, index, text]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl" data-testid="widget-library">
        <DialogHeader>
          <DialogTitle>{t("dashboard.library")}</DialogTitle>
          <DialogDescription>{t("dashboard.libraryIntro")}</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" placeholder={t("dashboard.librarySearch")} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <ul className="max-h-[50vh] space-y-2 overflow-y-auto">
          {list.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">{t("dashboard.libraryEmpty")}</li>}
          {list.map((w) => {
            const pkg = index.packages.get(w.package);
            const [cols, rows] = w.size?.default ?? [4, 3];
            return (
              <li key={w.key} className="flex items-center gap-3 rounded-lg border p-3">
                <AppIcon src={pkg?.iconUrl} name={text(pkg?.name) || w.package} className="size-8 text-sm" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{text(w.title)}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {text(pkg?.name)} · {cols} × {rows}
                    {w.description ? " · " + text(w.description) : ""}
                  </div>
                </div>
                <Button size="sm" variant="outline" onClick={() => onAdd(w)} data-testid={"add-" + w.key}>
                  <PlusIcon /> {t("dashboard.addOne")}
                </Button>
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
