import { BellIcon, LogOutIcon, MenuIcon, MonitorIcon, MoonIcon, SearchIcon, SettingsIcon, SunIcon } from "lucide-react";
import { Link, useNavigate } from "react-router";
import type { ThemePreference } from "../api/types";
import { Button } from "../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import { Tip } from "../components/ui/tooltip";
import { useShell } from "../shell/context";

export function TopBar() {
  const { t, session, prefs, updatePrefs, logout, ui } = useShell();
  const navigate = useNavigate();
  const tenant = session.tenant;
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-2 border-b bg-background px-2 pt-[env(safe-area-inset-top)] md:h-14 md:px-4">
      <Button variant="ghost" size="icon" className="md:hidden" aria-label={t("nav.menu")} onClick={() => ui.setDrawerOpen(true)}>
        <MenuIcon />
      </Button>
      <Link to="/" className="hidden items-center gap-2 font-semibold md:flex">
        {tenant.logoUrl ? <img src={tenant.logoUrl} alt="" className="size-6 rounded" /> : <span className="flex size-6 items-center justify-center rounded bg-primary text-xs text-primary-foreground">B</span>}
        <span className="max-w-48 truncate">{tenant.name}</span>
      </Link>
      {/* On phones the bar shows where the user is: the app's title, mirrored from its document. */}
      <div className="min-w-0 flex-1 truncate text-center text-sm font-medium md:hidden" data-testid="mobile-title">
        {ui.title || tenant.name}
      </div>
      <div className="hidden flex-1 justify-center md:flex">
        <Button variant="outline" className="h-9 w-full max-w-md justify-start gap-2 text-muted-foreground max-xl:w-9 max-xl:justify-center max-xl:px-0" onClick={() => navigate("/apps")}>
          <SearchIcon />
          <span className="max-xl:hidden">{t("top.search")}</span>
          <kbd className="ml-auto rounded border bg-muted px-1.5 text-[11px] max-xl:hidden">⌘K</kbd>
        </Button>
      </div>
      <Tip label={t("top.notifications")} side="bottom">
        <Button variant="ghost" size="icon" aria-label={t("top.notifications")}>
          <BellIcon />
        </Button>
      </Tip>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="rounded-full" aria-label={session.user.name} data-testid="user-menu">
            {session.user.avatarUrl ? (
              <img src={session.user.avatarUrl} alt="" className="size-7 rounded-full" />
            ) : (
              <span className="flex size-7 items-center justify-center rounded-full bg-muted text-xs font-medium">{session.user.name.charAt(0).toUpperCase()}</span>
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="text-foreground">
            <div className="truncate text-sm font-medium">{session.user.name}</div>
            {session.user.email && <div className="truncate text-xs font-normal text-muted-foreground">{session.user.email}</div>}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>{t("theme.label")}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={prefs.theme} onValueChange={(v) => updatePrefs((p) => ({ ...p, theme: v as ThemePreference }))}>
            <DropdownMenuRadioItem value="light">
              <SunIcon /> {t("theme.light")}
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="dark">
              <MoonIcon /> {t("theme.dark")}
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="system">
              <MonitorIcon /> {t("theme.system")}
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => navigate("/settings")}>
            <SettingsIcon /> {t("user.settings")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void logout()} data-testid="logout">
            <LogOutIcon /> {t("user.logout")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
