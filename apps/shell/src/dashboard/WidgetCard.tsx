import type { AppInstance } from "@graftweb/host";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@bizsnap/ui/components";
import { ArrowDownIcon, ArrowUpIcon, GripVerticalIcon, MoreHorizontalIcon, RefreshCwIcon, SettingsIcon, Trash2Icon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { DashboardItem } from "../api/types";
import type { IndexedWidget } from "../catalog";
import { cn } from "../lib/utils";
import { useShell } from "../shell/context";
import { WidgetBody, widgetInstanceId } from "./WidgetBody";

export type HandleKind = "move" | "resize";

export interface CardActions {
  settings(item: DashboardItem): void;
  remove(item: DashboardItem): void;
  /** Edit mode, by pointer: the gesture starts on a handle. */
  pointerDown(e: PointerEvent<HTMLElement>, item: DashboardItem, kind: HandleKind): void;
  pointerMove(e: PointerEvent<HTMLElement>): void;
  pointerUp(e: PointerEvent<HTMLElement>): void;
  /** Edit mode, by keyboard: one cell at a time. */
  step(item: DashboardItem, kind: HandleKind, dx: number, dy: number): void;
}

/** The frame the Shell draws around a widget: title, badge, menu; handles in edit mode. */
export function WidgetCard({
  item,
  decl,
  editing,
  dragging,
  compactLayout,
  actions,
}: {
  item: DashboardItem;
  decl: IndexedWidget | undefined;
  editing: boolean;
  dragging: boolean;
  /** Phones: one column, reordered with buttons. */
  compactLayout: boolean;
  actions: CardActions;
}) {
  const { t, text, widgets } = useShell();
  const [title, setTitle] = useState<string | null>(null);
  const [badge, setBadge] = useState<string | null>(null);
  const instance = useRef<AppInstance | null>(null);
  const onInstance = useCallback((inst: AppInstance | null) => {
    instance.current = inst;
  }, []);
  const name = title ?? (decl ? text(decl.title) : t("widget.missing"));

  // What the widget may do to its frame (bizsnap.widget).
  const itemRef = useRef(item);
  itemRef.current = item;
  useEffect(() => {
    const id = widgetInstanceId(item.placement);
    widgets.set(id, { setTitle, setBadge, openSettings: () => actions.settings(itemRef.current) });
    return () => void widgets.delete(id);
  }, [widgets, item.placement, actions]);

  const keyStep = (kind: HandleKind) => (e: KeyboardEvent) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault();
    actions.step(item, kind, d[0]!, d[1]!);
  };

  return (
    <section
      className={cn("relative flex size-full flex-col overflow-hidden rounded-xl border bg-card text-card-foreground", dragging && "shadow-lg ring-2 ring-ring/40", editing && !dragging && "shadow-xs")}
      aria-label={name}
      data-testid={"widget-" + item.placement}
    >
      <header className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
        {editing && !compactLayout && (
          <button
            type="button"
            className="-ml-1 flex size-6 cursor-grab touch-none items-center justify-center rounded text-muted-foreground hover:bg-muted active:cursor-grabbing"
            aria-label={t("widget.move")}
            onPointerDown={(e) => actions.pointerDown(e, item, "move")}
            onPointerMove={actions.pointerMove}
            onPointerUp={actions.pointerUp}
            onPointerCancel={actions.pointerUp}
            onKeyDown={keyStep("move")}
            data-testid="widget-move"
          >
            <GripVerticalIcon className="size-4" />
          </button>
        )}
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</h2>
        {badge && <span className="rounded-full bg-muted px-2 text-xs font-medium tabular-nums" data-testid="widget-badge">{badge}</span>}
        {editing && compactLayout ? (
          <>
            <Button size="icon-sm" variant="ghost" aria-label={t("widget.moveUp")} onClick={() => actions.step(item, "move", 0, -1)}>
              <ArrowUpIcon />
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label={t("widget.moveDown")} onClick={() => actions.step(item, "move", 0, 1)}>
              <ArrowDownIcon />
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label={t("widget.remove")} onClick={() => actions.remove(item)}>
              <Trash2Icon />
            </Button>
          </>
        ) : editing ? (
          <Button size="icon-sm" variant="ghost" aria-label={t("widget.remove")} onClick={() => actions.remove(item)} data-testid="widget-remove">
            <Trash2Icon />
          </Button>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label={t("widget.menu")} data-testid="widget-menu">
                <MoreHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {decl && (
                <DropdownMenuItem onSelect={() => void instance.current?.reload()}>
                  <RefreshCwIcon /> {t("widget.refresh")}
                </DropdownMenuItem>
              )}
              {decl?.configSchemaUrl && (
                <DropdownMenuItem onSelect={() => actions.settings(item)}>
                  <SettingsIcon /> {t("widget.settings")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem variant="destructive" onSelect={() => actions.remove(item)}>
                <Trash2Icon /> {t("widget.remove")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>
      {decl ? <WidgetBody item={item} decl={decl} onInstance={onInstance} /> : <p className="p-4 text-sm text-muted-foreground">{t("widget.missingHint")}</p>}
      {editing && (
        <>
          {/* The frame below would take the pointer: in edit mode the widget only shows. */}
          <div className="absolute inset-x-0 top-10 bottom-0" aria-hidden />
          {!compactLayout && (
            <button
              type="button"
              className="absolute right-0.5 bottom-0.5 flex size-5 cursor-se-resize touch-none items-end justify-end rounded-br-lg p-0.5 text-muted-foreground"
              aria-label={t("widget.resize")}
              onPointerDown={(e) => actions.pointerDown(e, item, "resize")}
              onPointerMove={actions.pointerMove}
              onPointerUp={actions.pointerUp}
              onPointerCancel={actions.pointerUp}
              onKeyDown={keyStep("resize")}
              data-testid="widget-resize"
            >
              <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden>
                <path d="M9 1v8H1" fill="none" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            </button>
          )}
        </>
      )}
    </section>
  );
}
