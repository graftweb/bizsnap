import { Button } from "@bizsnap/ui/components";
import { LayoutDashboardIcon, PencilIcon, PlusIcon, RotateCcwIcon } from "lucide-react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import type { DashboardItem } from "../api/types";
import type { IndexedWidget } from "../catalog";
import { Page } from "../layout/AppLayout";
import { TABLET, useMediaQuery } from "../lib/media";
import { cn } from "../lib/utils";
import { useShell } from "../shell/context";
import { cellsOf, clampSize, compact, firstFit, GAP_PX, moveItem, pixelsOf, resizeItem, ROW_PX, rowsOf, sorted, type SizeLimits } from "./grid";
import { WidgetCard, type CardActions, type HandleKind } from "./WidgetCard";
import { WidgetLibrary } from "./WidgetLibrary";
import { WidgetSettings } from "./WidgetSettings";

type Item = DashboardItem & { id: string };

const withId = (items: readonly DashboardItem[]): Item[] => items.map((i) => ({ ...i, id: i.placement }));
const strip = (items: readonly Item[]): DashboardItem[] => items.map(({ id: _id, ...i }) => i);

interface Gesture {
  id: string;
  kind: HandleKind;
  pointer: number;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
}

function newPlacement(): string {
  return typeof crypto?.randomUUID === "function" ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
}

/** The dashboard: a 12-column grid of widgets (one column on phones) that the user arranges in edit mode. */
export function DashboardPage() {
  const { t, prefs, updatePrefs, index, api } = useShell();
  const wide = useMediaQuery(TABLET);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Item[]>([]);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [library, setLibrary] = useState(false);
  const [settingsOf, setSettingsOf] = useState<DashboardItem | null>(null);
  const saved = useMemo(() => compact(withId(prefs.dashboard ?? [])), [prefs.dashboard]);
  const items = editing ? draft : saved;

  const declOf = useCallback((i: DashboardItem): IndexedWidget | undefined => index.widgets.find((w) => w.package === i.package && w.id === i.widget), [index]);
  const limitsOf = useCallback((i: DashboardItem): SizeLimits => declOf(i)?.size ?? {}, [declOf]);

  const gridRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e?.contentRect.width ?? 0));
    ro.observe(el);
    setWidth(el.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, [wide, items.length > 0]);

  // Where everything goes while a handle is dragged.
  const preview = useMemo(() => {
    if (!gesture || width === 0) return items;
    const it = items.find((i) => i.id === gesture.id);
    if (!it) return items;
    const d = cellsOf(width, gesture.dx, gesture.dy);
    return gesture.kind === "move" ? moveItem(items, it.id, it.x + d.x, it.y + d.y) : resizeItem(items, it.id, it.w + d.x, it.h + d.y, limitsOf(it));
  }, [gesture, items, width, limitsOf]);

  const save = (next: DashboardItem[]) => updatePrefs((p) => ({ ...p, dashboard: next }));
  const change = (next: Item[]) => (editing ? setDraft(compact(next)) : save(strip(compact(next))));

  const actionsRef = useRef<CardActions>(null!);
  actionsRef.current = {
    settings: (item) => setSettingsOf(item),
    remove: (item) => change(items.filter((i) => i.id !== item.placement)),
    pointerDown: (e, item, kind) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setGesture({ id: item.placement, kind, pointer: e.pointerId, startX: e.clientX, startY: e.clientY, dx: 0, dy: 0 });
    },
    pointerMove: (e) => {
      if (!gesture || e.pointerId !== gesture.pointer) return;
      setGesture({ ...gesture, dx: e.clientX - gesture.startX, dy: e.clientY - gesture.startY });
    },
    pointerUp: (e) => {
      if (!gesture || e.pointerId !== gesture.pointer) return;
      setDraft(compact(preview));
      setGesture(null);
    },
    step: (item, kind, dx, dy) => {
      const it = items.find((i) => i.id === item.placement);
      if (!it) return;
      if (!wide) {
        // One column: move up or down past the neighbour.
        const order = sorted(items);
        const at = order.findIndex((i) => i.id === it.id);
        const other = order[at + dy];
        if (!other) return;
        change(items.map((i) => (i.id === it.id ? { ...i, x: other.x, y: other.y } : i.id === other.id ? { ...i, x: it.x, y: it.y } : i)));
        return;
      }
      change(kind === "move" ? moveItem(items, it.id, it.x + dx, it.y + dy) : resizeItem(items, it.id, it.w + dx, it.h + dy, limitsOf(it)));
    },
  };
  // Stable for the cards (their registrations depend on it), always calling the latest actions.
  const actions = useMemo<CardActions>(
    () => ({
      settings: (i) => actionsRef.current.settings(i),
      remove: (i) => actionsRef.current.remove(i),
      pointerDown: (e, i, k) => actionsRef.current.pointerDown(e, i, k),
      pointerMove: (e: PointerEvent<HTMLElement>) => actionsRef.current.pointerMove(e),
      pointerUp: (e: PointerEvent<HTMLElement>) => actionsRef.current.pointerUp(e),
      step: (i, k, dx, dy) => actionsRef.current.step(i, k, dx, dy),
    }),
    [],
  );

  const add = (w: IndexedWidget) => {
    const [cw, ch] = clampSize(...(w.size?.default ?? [4, 3]), w.size);
    const at = firstFit(items, cw, ch);
    const placement = newPlacement();
    change([...items, { id: placement, placement, package: w.package, widget: w.id, x: at.x, y: at.y, w: cw, h: ch }]);
    setLibrary(false);
  };

  const startEditing = () => {
    setDraft(saved);
    setEditing(true);
  };
  const done = () => {
    save(strip(compact(draft)));
    setEditing(false);
  };
  const reset = async () => {
    await api.resetPrefs(["dashboard"]).catch(() => undefined);
    const p = await api.prefs().catch(() => null);
    setDraft(compact(withId(p?.dashboard ?? [])));
  };

  const actionsBar = editing ? (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" onClick={() => setLibrary(true)} data-testid="dashboard-add">
        <PlusIcon /> {t("dashboard.add")}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => void reset()}>
        <RotateCcwIcon /> {t("dashboard.reset")}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
        {t("common.cancel")}
      </Button>
      <Button size="sm" onClick={done} data-testid="dashboard-done">
        {t("dashboard.done")}
      </Button>
    </div>
  ) : (
    <Button variant="outline" size="sm" onClick={startEditing} data-testid="dashboard-edit">
      <PencilIcon /> {t("dashboard.edit")}
    </Button>
  );

  const settingsDecl = settingsOf ? declOf(settingsOf) : undefined;
  const dragging = gesture?.id;
  const rows = Math.max(rowsOf(preview), editing ? rowsOf(preview) + 2 : 0);

  return (
    <Page title={t("dashboard.title")} actions={actionsBar}>
      {items.length === 0 && !editing ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed p-12 text-center">
          <LayoutDashboardIcon className="mb-3 size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{t("dashboard.empty")}</p>
          <Button variant="outline" className="mt-4" onClick={() => (startEditing(), setLibrary(true))}>
            <PlusIcon /> {t("dashboard.add")}
          </Button>
        </div>
      ) : wide ? (
        <div
          ref={gridRef}
          className={cn("relative", editing && "rounded-lg")}
          style={{
            height: rows * ROW_PX + Math.max(0, rows - 1) * GAP_PX,
            ...(editing && width > 0 ? gridBackground(width) : {}),
          }}
          data-testid="dashboard-grid"
        >
          {width > 0 &&
            preview.map((it) => {
              const target = pixelsOf(it, width);
              const isDragged = it.id === dragging;
              const original = isDragged ? items.find((i) => i.id === it.id)! : it;
              const p = isDragged ? pixelsOf(original, width) : target;
              const style = isDragged
                ? gesture!.kind === "move"
                  ? { left: p.left + gesture!.dx, top: p.top + gesture!.dy, width: p.width, height: p.height }
                  : { left: p.left, top: p.top, width: Math.max(40, p.width + gesture!.dx), height: Math.max(40, p.height + gesture!.dy) }
                : target;
              return (
                <div key={it.id}>
                  {isDragged && <div className="absolute rounded-xl border-2 border-dashed border-ring/50 bg-primary/5" style={target} />}
                  <div className={cn("absolute", isDragged ? "z-10" : "transition-[left,top,width,height] duration-150")} style={style} data-x={it.x} data-y={it.y} data-w={it.w} data-h={it.h}>
                    <WidgetCard item={it} decl={declOf(it)} editing={editing} dragging={isDragged} compactLayout={false} actions={actions} />
                  </div>
                </div>
              );
            })}
        </div>
      ) : (
        <div className="flex flex-col gap-4" data-testid="dashboard-list">
          {sorted(items).map((it) => (
            <div key={it.id} style={{ height: it.h * ROW_PX + (it.h - 1) * GAP_PX }}>
              <WidgetCard item={it} decl={declOf(it)} editing={editing} dragging={false} compactLayout actions={actions} />
            </div>
          ))}
        </div>
      )}
      <WidgetLibrary open={library} onOpenChange={setLibrary} onAdd={add} />
      <WidgetSettings
        item={settingsOf}
        decl={settingsDecl}
        onClose={() => setSettingsOf(null)}
        onSave={(config) => {
          const id = settingsOf!.placement;
          change(items.map((i) => (i.id === id ? { ...i, config } : i)));
          setSettingsOf(null);
        }}
      />
    </Page>
  );
}

/** Edit mode: the cells, tinted. */
function gridBackground(width: number): React.CSSProperties {
  const col = (width - GAP_PX * 11) / 12;
  return {
    backgroundImage: [
      `repeating-linear-gradient(to bottom, transparent 0 ${ROW_PX}px, var(--background) ${ROW_PX}px ${ROW_PX + GAP_PX}px)`,
      `repeating-linear-gradient(to right, var(--muted) 0 ${col}px, transparent ${col}px ${col + GAP_PX}px)`,
    ].join(", "),
  };
}
