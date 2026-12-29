import { Dialog, DialogContent, DialogTitle } from "@bizsnap/ui/components";
import { CornerDownLeftIcon, SearchIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router";
import { cn } from "../lib/utils";
import { useShell } from "../shell/context";
import { paletteItems, searchPalette, type PaletteItem } from "../shell/palette";
import { AppIcon } from "./AppIcon";
import { ADMIN_NAV, MAIN_NAV, SETTINGS_NAV } from "./nav";

/** ⌘K: find a page, an app or a shortcut by name, and go there. */
export function CommandPalette() {
  const { t, ui, index, text, session } = useShell();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const all = useMemo(() => {
    const pages = [...MAIN_NAV, SETTINGS_NAV, ...(session.admin ? [ADMIN_NAV] : [])].map((e) => ({ label: t(e.label), path: e.to }));
    return paletteItems(index, text, pages);
  }, [index, text, t, session.admin]);
  const results = useMemo(() => searchPalette(all, q), [all, q]);

  useEffect(() => {
    if (ui.paletteOpen) {
      setQ("");
      setActive(0);
    }
  }, [ui.paletteOpen]);
  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const go = (item: PaletteItem | undefined) => {
    if (!item) return;
    ui.setPaletteOpen(false);
    void navigate(item.path);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = results.length;
      if (n) setActive((a) => (a + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(results[active]);
    }
  };
  const kindLabel = { page: t("palette.page"), app: t("palette.app"), shortcut: t("palette.shortcut") };

  return (
    <Dialog open={ui.paletteOpen} onOpenChange={ui.setPaletteOpen}>
      <DialogContent className="top-[15%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl" showCloseButton={false} aria-describedby={undefined} data-testid="palette">
        <DialogTitle className="sr-only">{t("palette.title")}</DialogTitle>
        <div className="flex items-center gap-2 border-b px-3">
          <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            placeholder={t("palette.placeholder")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            role="combobox"
            aria-expanded
            aria-controls="palette-results"
            aria-activedescendant={results[active] ? "palette-" + active : undefined}
            aria-label={t("palette.title")}
          />
        </div>
        {results.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">{t("palette.empty")}</p>
        ) : (
          <ul ref={listRef} id="palette-results" role="listbox" className="max-h-[min(60vh,400px)] overflow-y-auto p-1.5">
            {results.map((item, i) => (
              <li
                key={item.id}
                id={"palette-" + i}
                role="option"
                aria-selected={i === active}
                className={cn("flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 text-sm", i === active && "bg-accent text-accent-foreground")}
                onMouseMove={() => setActive(i)}
                onClick={() => go(item)}
                data-testid="palette-item"
              >
                <AppIcon src={item.iconUrl} name={item.label} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{item.label}</span>
                  {item.detail && <span className="block truncate text-xs text-muted-foreground">{item.detail}</span>}
                </span>
                <span className="shrink-0 text-[11px] text-muted-foreground">{kindLabel[item.kind]}</span>
                {i === active && <CornerDownLeftIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
