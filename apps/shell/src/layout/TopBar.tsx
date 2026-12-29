import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@bizsnap/ui/components";
import { Tip } from "../components/tip";
import { BellIcon, LogOutIcon, MenuIcon, MonitorIcon, MoonIcon, SearchIcon, SettingsIcon, SunIcon } from "lucide-react";
import { Link, useNavigate } from "react-router";
import type { ThemePreference } from "../api/types";
import { useShell } from "../shell/context";
import { useNotifications } from "../shell/notifications";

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
      <NotificationsMenu />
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

function NotificationsMenu() {
  const { t, notifications, appName } = useShell();
  const navigate = useNavigate();
  const { items, unread } = useNotifications(notifications);
  return (
    <DropdownMenu onOpenChange={(open) => open && notifications.markRead()}>
      <Tip label={t("top.notifications")} side="bottom">
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="relative" aria-label={t("top.notifications")} data-testid="notifications">
            <BellIcon />
            {unread > 0 && (
              <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] leading-none font-medium text-white tabular-nums" data-testid="unread">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </Button>
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel className="flex items-center justify-between text-foreground">
          {t("top.notifications")}
          {items.length > 0 && (
            <button type="button" className="text-xs font-normal text-muted-foreground hover:text-foreground" onClick={() => notifications.clear()}>
              {t("notify.clear")}
            </button>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items.length === 0 ? (
          <div className="px-2 py-6 text-center text-sm text-muted-foreground">{t("notify.empty")}</div>
        ) : (
          <div className="max-h-96 overflow-y-auto">
            {items.map((n) => (
              <DropdownMenuItem key={n.id} className="flex-col items-start gap-0.5" onSelect={() => n.path && navigate(n.path)} data-testid="notification">
                <span className="w-full truncate font-medium">{n.title}</span>
                {n.body && <span className="line-clamp-2 text-xs text-muted-foreground">{n.body}</span>}
                <span className="text-[11px] text-muted-foreground">{appName(n.appId)}</span>
              </DropdownMenuItem>
            ))}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
