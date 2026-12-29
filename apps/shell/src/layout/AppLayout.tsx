import { Sheet, SheetContent, SheetTitle } from "@bizsnap/ui/components";
import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router";
import { useShell } from "../shell/context";
import { BottomNav } from "./BottomNav";
import { CommandPalette } from "./CommandPalette";
import { ConnectionBanner } from "./ConnectionBanner";
import { SidePanel } from "./SidePanel";
import { Sidebar, SidebarItems } from "./Sidebar";
import { TopBar } from "./TopBar";

/** Top bar, sidebar (a drawer on phones), the main area, and the bottom navigation on phones. */
export function AppLayout() {
  const { ui, t, session } = useShell();
  const [railOpen, setRailOpen] = useState(false);
  const location = useLocation();
  // A navigation closes whatever floats over the content.
  useEffect(() => {
    ui.setDrawerOpen(false);
    setRailOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);
  return (
    <div className="flex h-full flex-col">
      <TopBar />
      <ConnectionBanner />
      <div className="relative flex min-h-0 flex-1">
        <Sidebar railOpen={railOpen} setRailOpen={setRailOpen} />
        <main className="relative min-w-0 flex-1 overflow-hidden" data-testid="main">
          <Outlet />
        </main>
        <SidePanel />
      </div>
      <BottomNav />
      <CommandPalette />
      <Sheet open={ui.drawerOpen} onOpenChange={ui.setDrawerOpen}>
        <SheetContent side="left" aria-describedby={undefined}>
          <SheetTitle className="flex h-[52px] items-center border-b px-4 text-sm font-semibold">{session.tenant.name || t("app.name")}</SheetTitle>
          <SidebarItems onNavigate={() => ui.setDrawerOpen(false)} />
        </SheetContent>
      </Sheet>
    </div>
  );
}

/** A Shell page: scrolls inside the main area. */
export function Page({ title, actions, children }: { title: string; actions?: React.ReactNode; children: React.ReactNode }) {
  const { ui } = useShell();
  // The phone's top bar shows the page's title.
  useEffect(() => {
    ui.setTitle(title);
    return () => ui.setTitle("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title]);
  return (
    <div className="absolute inset-0 overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl p-4 md:p-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h1 className="text-xl font-semibold whitespace-nowrap">{title}</h1>
          {actions}
        </div>
        {children}
      </div>
    </div>
  );
}
