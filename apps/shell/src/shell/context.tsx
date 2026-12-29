import type { Localized } from "@bizsnap/manifest";
import type { GraftHost } from "@graftweb/host";
import { createContext, useContext, useSyncExternalStore } from "react";
import type { Prefs, Session, ShellApi } from "../api/types";
import type { CatalogIndex } from "../catalog";
import type { WidgetFrame } from "../graft/contracts";
import type { PermissionBroker } from "../graft/permissions";
import type { TimingStore } from "../graft/timing";
import type { Translate, UiLocale } from "../i18n";
import type { DialogQueue } from "./dialogs";
import type { NotificationStore } from "./notifications";
import type { ThemeMode } from "@bizsnap/ui";

export type AppStatus = "pending" | "ready" | "failed";

/** Which apps CatalogSync has brought up to date in this browser. */
export class AppStatusStore {
  #status = new Map<string, AppStatus>();
  #errors = new Map<string, string>();
  #listeners = new Set<() => void>();
  #version = 0;

  set(appId: string, status: AppStatus, error?: string): void {
    this.#status.set(appId, status);
    if (error) this.#errors.set(appId, error);
    else this.#errors.delete(appId);
    this.#version++;
    for (const fn of this.#listeners) fn();
  }
  get(appId: string): AppStatus {
    return this.#status.get(appId) ?? "pending";
  }
  error(appId: string): string | undefined {
    return this.#errors.get(appId);
  }
  version = (): number => this.#version;
  subscribe = (fn: () => void): (() => void) => {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  };
}

export interface ShellContextValue {
  api: ShellApi;
  session: Session;
  host: GraftHost;
  index: CatalogIndex;
  prefs: Prefs;
  updatePrefs(change: (p: Prefs) => Prefs): void;
  locale: UiLocale;
  t: Translate;
  text(value: Localized | undefined): string;
  theme: ThemeMode;
  dialogs: DialogQueue;
  broker: PermissionBroker;
  status: AppStatusStore;
  widgets: Map<string, WidgetFrame>;
  notifications: NotificationStore;
  /** Server-Timing of the apps' backend calls from this browser. */
  timing: TimingStore;
  /** The display name of an app: its package's name. */
  appName(appId: string): string;
  /** Saves the user's profile (PATCH /api/me) and updates the session with it. */
  updateUser(patch: { name?: string; locale?: string; timeZone?: string }): Promise<void>;
  logout(): Promise<void>;
  /** offline: the browser is; unreachable: the backend's event stream has been down for a while. */
  connection: "online" | "offline" | "unreachable";
  /** The mobile drawer, the command palette, and the title of the app on screen. */
  ui: { drawerOpen: boolean; setDrawerOpen(open: boolean): void; paletteOpen: boolean; setPaletteOpen(open: boolean): void; title: string; setTitle(title: string): void };
}

export const ShellContext = createContext<ShellContextValue | null>(null);

export function useShell(): ShellContextValue {
  const v = useContext(ShellContext);
  if (!v) throw new Error("useShell outside the Shell");
  return v;
}

export function useAppStatus(appId: string | undefined): { status: AppStatus; error?: string } {
  const { status } = useShell();
  useSyncExternalStore(status.subscribe, status.version, status.version);
  if (!appId) return { status: "failed" };
  const e = status.error(appId);
  return e ? { status: status.get(appId), error: e } : { status: status.get(appId) };
}
