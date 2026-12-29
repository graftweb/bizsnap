import * as React from "react";
import { ListFilterIcon, SearchIcon, XIcon } from "lucide-react";
import { cn } from "../lib/cn.js";
import { useUiTexts } from "../lib/texts.js";
import { Button } from "./ui/button.js";
import { Input } from "./ui/input.js";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "./ui/sheet.js";

export interface ActiveFilter {
  id: string;
  label: React.ReactNode;
}

export interface FilterBarProps extends React.ComponentProps<"div"> {
  /** The search text, controlled. */
  search?: string;
  /** Called 300 ms after the user stops typing (debounced). */
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  /** The filter controls: inline where there is room, in a sheet on narrow screens. */
  filters?: React.ReactNode;
  /** The filters in effect, shown as removable chips. */
  active?: ActiveFilter[];
  onRemove?: (id: string) => void;
  onClearAll?: () => void;
  /** Buttons at the end, such as export or column settings. */
  actions?: React.ReactNode;
  /** Texts, for translation. */
  labels?: { filters?: string; clearAll?: string; remove?: string; search?: string };
}

/** Search, filters and the filters in effect, above a list. */
export function FilterBar({ search, onSearchChange, searchPlaceholder, filters, active, onRemove, onClearAll, actions, labels, className, ...props }: FilterBarProps) {
  const [text, setText] = React.useState(search ?? "");
  React.useEffect(() => setText(search ?? ""), [search]);
  React.useEffect(() => {
    if (!onSearchChange || text === (search ?? "")) return;
    const t = setTimeout(() => onSearchChange(text), 300);
    return () => clearTimeout(t);
  }, [text, search, onSearchChange]);
  const texts = useUiTexts();
  const l = { filters: texts.filters, clearAll: texts.clearAll, remove: texts.removeFilter, search: texts.search, ...labels };

  return (
    <div data-slot="filter-bar" className={cn("@container flex flex-col gap-2", className)} {...props}>
      <div className="flex items-center gap-2">
        {onSearchChange && (
          <div className="relative min-w-0 flex-1 @3xl:max-w-80">
            <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label={l.search} placeholder={searchPlaceholder ?? l.search} value={text} onChange={(e) => setText(e.target.value)} className="pl-8" />
          </div>
        )}
        {filters && (
          <>
            <div className="hidden items-center gap-2 @3xl:flex">{filters}</div>
            <Sheet>
              <SheetTrigger asChild>
                <Button variant="outline" className="@3xl:hidden">
                  <ListFilterIcon aria-hidden />
                  {l.filters}
                  {active && active.length > 0 && <span className="tabular text-muted-foreground">{active.length}</span>}
                </Button>
              </SheetTrigger>
              <SheetContent side="bottom" className="max-h-[90%]">
                <SheetHeader>
                  <SheetTitle>{l.filters}</SheetTitle>
                </SheetHeader>
                <div className="flex flex-col gap-(--bs-field-gap) overflow-y-auto px-4 pb-4">{filters}</div>
              </SheetContent>
            </Sheet>
          </>
        )}
        {actions && <div className="ml-auto flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {active && active.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {active.map((f) => (
            <span key={f.id} className="inline-flex h-6 items-center gap-1 rounded-sm bg-secondary pr-0.5 pl-2 text-xs text-secondary-foreground">
              {f.label}
              {onRemove && (
                <button type="button" aria-label={l.remove} onClick={() => onRemove(f.id)} className="inline-flex size-5 items-center justify-center rounded-sm hover:bg-accent">
                  <XIcon aria-hidden className="size-3" />
                </button>
              )}
            </span>
          ))}
          {onClearAll && (
            <Button variant="link" size="sm" onClick={onClearAll}>
              {l.clearAll}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
