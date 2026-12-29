import { Sheet, SheetContent, SheetTitle } from "@bizsnap/ui/components";
import { HouseIcon, LayoutGridIcon, StarIcon, UserIcon } from "lucide-react";
import { useState } from "react";
import { Link, NavLink } from "react-router";
import { cn } from "../lib/utils";
import { useShell } from "../shell/context";
import { AppIcon } from "./AppIcon";
import { usePinned } from "./Sidebar";

const tab = ({ isActive }: { isActive: boolean }) =>
  cn("flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px]", isActive ? "text-foreground" : "text-muted-foreground");

/** Phones: the four destinations at the bottom, above the home indicator. */
export function BottomNav() {
  const { t } = useShell();
  const [favorites, setFavorites] = useState(false);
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
      <button type="button" className={tab({ isActive: favorites })} onClick={() => setFavorites(true)} data-testid="favorites">
        <StarIcon className="size-5" />
        {t("nav.favorites")}
      </button>
      <NavLink to="/settings" className={tab}>
        <UserIcon className="size-5" />
        {t("nav.me")}
      </NavLink>
      <Favorites open={favorites} onOpenChange={setFavorites} />
    </nav>
  );
}

/** The pinned shortcuts, as a sheet from the bottom. */
function Favorites({ open, onOpenChange }: { open: boolean; onOpenChange(open: boolean): void }) {
  const { t, text, index } = useShell();
  const pinned = usePinned();
  const close = () => onOpenChange(false);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[70vh] gap-0 rounded-t-xl pb-[env(safe-area-inset-bottom)]" aria-describedby={undefined} data-testid="favorites-sheet">
        <SheetTitle className="border-b px-4 py-3 text-sm font-semibold">{t("nav.favorites")}</SheetTitle>
        <div className="overflow-y-auto p-2">
          {pinned.length === 0 ? (
            <p className="px-2 py-6 text-center text-sm text-muted-foreground">
              {t("nav.favoritesEmpty")}{" "}
              <Link to="/apps" className="underline" onClick={close}>
                {t("nav.apps")}
              </Link>
            </p>
          ) : (
            pinned.map((s) => {
              const name = text(s.title);
              return (
                <Link key={s.key} to={s.path} onClick={close} className="flex h-11 items-center gap-3 rounded-md px-2.5 text-sm hover:bg-accent" data-testid={"favorite-" + s.key}>
                  <AppIcon src={s.iconUrl ?? index.packages.get(s.package)?.iconUrl} name={name} />
                  <span className="truncate">{name}</span>
                </Link>
              );
            })
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
