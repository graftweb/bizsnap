import { Tip } from "../components/tip";
import { PanelLeftCloseIcon, PanelLeftOpenIcon, XIcon } from "lucide-react";
import { useState, type DragEvent, type KeyboardEvent } from "react";
import { NavLink, useMatch, useResolvedPath } from "react-router";
import type { IndexedShortcut } from "../catalog";
import { useMediaQuery, WIDE } from "../lib/media";
import { cn } from "../lib/utils";
import { useShell } from "../shell/context";
import { AppIcon } from "./AppIcon";
import { ADMIN_NAV, MAIN_NAV, type NavEntry } from "./nav";
import { movePinned, stepPinned } from "./pinned";

/** The pinned shortcuts that still exist, in the user's order. */
export function usePinned(): IndexedShortcut[] {
  const { prefs, index } = useShell();
  const byKey = new Map(index.shortcuts.map((s) => [s.key, s]));
  return prefs.pinned
    .map((k) => byKey.get(k))
    .filter((s): s is IndexedShortcut => s !== undefined);
}

const itemClass = (active: boolean, compact: boolean) =>
  cn(
    "flex h-9 items-center gap-3 rounded-md px-2.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
    active
      ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
      : "text-sidebar-foreground/80 hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground",
    compact && "justify-center px-0",
  );

/** A sidebar link. Its class is computed here: the tooltip trigger's Slot cannot merge NavLink's class function. */
function SideLink({
  to,
  end = false,
  compact,
  label,
  onNavigate,
  onKeyDown,
  testId,
  children,
}: {
  to: string;
  end?: boolean;
  compact: boolean;
  label: string;
  onNavigate?: (() => void) | undefined;
  onKeyDown?: ((e: KeyboardEvent) => void) | undefined;
  testId?: string;
  children: React.ReactNode;
}) {
  const active = useMatch({ path: useResolvedPath(to).pathname, end }) !== null;
  return (
    <Tip label={compact ? label : undefined}>
      <NavLink
        to={to}
        end={end}
        onClick={onNavigate}
        onKeyDown={onKeyDown}
        data-testid={testId}
        className={itemClass(active, compact)}
        aria-label={compact ? label : undefined}
      >
        {children}
        {!compact && <span className="truncate">{label}</span>}
      </NavLink>
    </Tip>
  );
}

const DRAG_TYPE = "application/x-bizsnap-pinned";

/**
 * A pinned shortcut. Expanded, it can be dragged to another place or unpinned; with the keyboard, Alt+Shift+Up and
 * Alt+Shift+Down move it.
 */
function PinnedItem({
  shortcut: s,
  visible,
  compact,
  onNavigate,
  dragging,
  setDragging,
}: {
  shortcut: IndexedShortcut;
  visible: IndexedShortcut[];
  compact: boolean;
  onNavigate?: (() => void) | undefined;
  dragging: string | null;
  setDragging: (key: string | null) => void;
}) {
  const { t, text, index, updatePrefs } = useShell();
  const [over, setOver] = useState<"before" | "after" | null>(null);
  const name = text(s.title);
  const keys = visible.map((v) => v.key);
  const editable = !compact;
  const half = (e: DragEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientY > r.top + r.height / 2 ? "after" : "before";
  };
  return (
    <div
      className={cn(
        "group relative rounded-md",
        dragging === s.key && "opacity-50",
        over === "before" && "shadow-[inset_0_2px_0_var(--color-primary)]",
        over === "after" && "shadow-[inset_0_-2px_0_var(--color-primary)]",
      )}
      draggable={editable}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, s.key);
        e.dataTransfer.effectAllowed = "move";
        setDragging(s.key);
      }}
      onDragEnd={() => setDragging(null)}
      onDragOver={(e) => {
        if (!editable || !dragging || dragging === s.key) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(half(e));
      }}
      onDragLeave={() => setOver(null)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(null);
        const key = e.dataTransfer.getData(DRAG_TYPE) || dragging;
        const after = half(e) === "after";
        if (key) updatePrefs((p) => ({ ...p, pinned: movePinned(p.pinned, key, s.key, after) }));
        setDragging(null);
      }}
    >
      <SideLink
        to={s.path}
        compact={compact}
        label={name}
        onNavigate={onNavigate}
        onKeyDown={(e) => {
          if (!editable || !e.altKey || !e.shiftKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
          e.preventDefault();
          const step = e.key === "ArrowUp" ? -1 : 1;
          updatePrefs((p) => ({ ...p, pinned: stepPinned(p.pinned, keys, s.key, step) }));
        }}
        testId={"pinned-" + s.key}
      >
        <AppIcon src={s.iconUrl ?? index.packages.get(s.package)?.iconUrl} name={name} />
      </SideLink>
      {editable && (
        <button
          type="button"
          className="absolute top-1/2 right-1 hidden size-7 -translate-y-1/2 items-center justify-center rounded text-muted-foreground group-focus-within:flex group-hover:flex hover:bg-background hover:text-foreground"
          aria-label={t("apps.unpin") + ": " + name}
          data-testid={"unpin-" + s.key}
          onClick={() => updatePrefs((p) => ({ ...p, pinned: p.pinned.filter((k) => k !== s.key) }))}
        >
          <XIcon className="size-3.5" />
        </button>
      )}
    </div>
  );
}

/**
 * The sidebar's items. compact: icons only (the rail), with tooltips. onNavigate: after a click (the mobile drawer
 * closes, the floating rail folds).
 */
export function SidebarItems({
  compact = false,
  onNavigate,
}: {
  compact?: boolean;
  onNavigate?: () => void;
}) {
  const { t, session } = useShell();
  const pinned = usePinned();
  const [dragging, setDragging] = useState<string | null>(null);
  const entry = (e: NavEntry) => (
    <SideLink
      key={e.to}
      to={e.to}
      end={e.end ?? false}
      compact={compact}
      label={t(e.label)}
      onNavigate={onNavigate}
    >
      <e.icon className="size-[18px] shrink-0" />
    </SideLink>
  );
  return (
    <nav
      className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2"
      aria-label={t("nav.menu")}
    >
      {MAIN_NAV.map(entry)}
      {pinned.length > 0 && (
        <>
          <div
            className={cn(
              "mt-3 mb-1 px-2.5 text-xs font-medium text-muted-foreground",
              compact && "sr-only",
            )}
          >
            {t("nav.pinned")}
          </div>
          {pinned.map((s) => (
            <PinnedItem key={s.key} shortcut={s} visible={pinned} compact={compact} onNavigate={onNavigate} dragging={dragging} setDragging={setDragging} />
          ))}
        </>
      )}
      {session.admin && <div className="mt-auto pt-3">{entry(ADMIN_NAV)}</div>}
    </nav>
  );
}

/**
 * The sidebar from 768 px: from 1280 px 256 px wide unless the user collapsed it; below, a 64 px rail that floats
 * open over the content.
 */
export function Sidebar({
  railOpen,
  setRailOpen,
}: {
  railOpen: boolean;
  setRailOpen: (v: boolean) => void;
}) {
  const { prefs, updatePrefs, t } = useShell();
  const wide = useMediaQuery(WIDE);
  const collapsed = prefs.sidebarCollapsed === true;
  const floating = !wide && railOpen;
  const compact = wide ? collapsed : !railOpen;
  const toggle = () =>
    wide
      ? updatePrefs((p) => ({ ...p, sidebarCollapsed: !collapsed }))
      : setRailOpen(!railOpen);
  return (
    <div
      className={cn(
        "relative hidden shrink-0 md:block",
        compact || floating ? "w-16" : "w-64",
      )}
    >
      <aside
        data-testid="sidebar"
        className={cn(
          "flex h-full flex-col border-r bg-sidebar text-sidebar-foreground",
          floating ? "absolute inset-y-0 left-0 z-40 w-64 shadow-lg" : "w-full",
        )}
      >
        <SidebarItems
          compact={compact}
          {...(floating ? { onNavigate: () => setRailOpen(false) } : {})}
        />
        <div className="border-t p-2">
          <button
            type="button"
            className="flex h-9 w-full items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent"
            onClick={toggle}
            aria-label={compact ? t("nav.expand") : t("nav.collapse")}
          >
            {compact ? (
              <PanelLeftOpenIcon className="size-4" />
            ) : (
              <PanelLeftCloseIcon className="size-4" />
            )}
          </button>
        </div>
      </aside>
      {floating && (
        <div
          className="fixed inset-0 z-30"
          aria-hidden
          onClick={() => setRailOpen(false)}
        />
      )}
    </div>
  );
}
