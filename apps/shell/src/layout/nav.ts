import { HouseIcon, LayoutGridIcon, SettingsIcon, ShieldIcon, type LucideIcon } from "lucide-react";
import type { MessageKey } from "../i18n";

export interface NavEntry {
  to: string;
  label: MessageKey;
  icon: LucideIcon;
  /** Active only on this exact path. */
  end?: boolean;
}

export const MAIN_NAV: NavEntry[] = [
  { to: "/", label: "nav.dashboard", icon: HouseIcon, end: true },
  { to: "/apps", label: "nav.apps", icon: LayoutGridIcon },
];

export const ADMIN_NAV: NavEntry = { to: "/admin", label: "nav.admin", icon: ShieldIcon };
export const SETTINGS_NAV: NavEntry = { to: "/settings", label: "nav.settings", icon: SettingsIcon };
