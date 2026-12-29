import { HouseIcon, LayoutGridIcon, StarIcon, UserIcon } from "lucide-react";
import { NavLink } from "react-router";
import { cn } from "../lib/utils";
import { useShell } from "../shell/context";

const tab = ({ isActive }: { isActive: boolean }) =>
  cn("flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px]", isActive ? "text-foreground" : "text-muted-foreground");

/** Phones: the four destinations at the bottom, above the home indicator. */
export function BottomNav() {
  const { t, ui } = useShell();
  return (
    <nav className="flex h-14 shrink-0 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden" aria-label={t("nav.menu")} data-testid="bottom-nav">
      <NavLink to="/" end className={tab}>
        <HouseIcon className="size-5" />
        {t("nav.dashboard")}
      </NavLink>
      <NavLink to="/apps" className={tab}>
        <LayoutGridIcon className="size-5" />
        {t("nav.apps")}
      </NavLink>
      <button type="button" className={tab({ isActive: false })} onClick={() => ui.setDrawerOpen(true)}>
        <StarIcon className="size-5" />
        {t("nav.favorites")}
      </button>
      <NavLink to="/settings" className={tab}>
        <UserIcon className="size-5" />
        {t("nav.me")}
      </NavLink>
    </nav>
  );
}
