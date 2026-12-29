/*
 * The host backend's API as the Shell uses it (services/host/API.md). Field names follow that document.
 */
import type { Localized, ManifestIssue, RouteDecl, ShortcutDecl, WidgetDecl } from "@bizsnap/manifest";
import type { NotificationInfo, PermissionResult, UserInfo } from "@bizsnap/sdk";

export type { Localized, ManifestIssue };

export interface TenantInfo {
  id: string;
  name: string;
  logoUrl?: string;
  brandColor?: string;
}

export interface Session {
  user: UserInfo;
  tenant: TenantInfo;
  /** The user may open the administration pages. */
  admin: boolean;
  /** The user must set a new password before anything else. */
  mustChangePassword?: boolean;
  expiresAt: string;
}

export interface CatalogApp {
  appId: string;
  /** The version in its graft.json. */
  version: string;
  /** Graft's content hash of the .graft: the Shell installs exactly this. */
  contentHash: string;
  /** Where the .graft is downloaded from. */
  url: string;
  hasBackend: boolean;
}

/** One installed package, filtered for the user. */
export interface CatalogPackage {
  id: string;
  version: string;
  name: Localized;
  description?: Localized;
  iconUrl?: string;
  /** bizsnap.json's requires.packages: apps of these packages may be called. */
  requires?: { packages?: Record<string, string> };
  apps: CatalogApp[];
  routes: RouteDecl[];
  widgets: (WidgetDecl & { configSchemaUrl?: string })[];
  shortcuts: (ShortcutDecl & { iconUrl?: string })[];
}

export interface Catalog {
  /** Goes up with every install, upgrade and uninstall in the tenant. */
  revision: number;
  packages: CatalogPackage[];
}

/** An app's delegated permissions for the user (GET /api/permissions?app=). */
export interface AppPermissions {
  app: string;
  requested: { permission: string; reason?: Localized }[];
  granted: string[];
  preTrusted: string[];
  consented: { permission: string; at: string }[];
  denied: string[];
  unavailable: string[];
}

export interface GrantRequest {
  app: string;
  allow: string[];
  deny?: string[];
  remember?: boolean;
}

export type ThemePreference = "light" | "dark" | "system";

/** A widget placed on a dashboard. */
export interface DashboardItem {
  /** Unique on the dashboard. */
  placement: string;
  package: string;
  widget: string;
  /** Position and size in cells of the 12-column grid. */
  x: number;
  y: number;
  w: number;
  h: number;
  config?: Record<string, unknown>;
}

/** The user's Shell preferences. */
export interface Prefs {
  theme: ThemePreference;
  /** BCP 47 tag; absent: the user's profile, then the browser's. */
  locale?: string;
  /** Shortcuts pinned to the sidebar, as "<package>/<shortcut>", in order. */
  pinned: string[];
  sidebarCollapsed?: boolean;
  dashboard?: DashboardItem[];
  density?: "comfortable" | "compact";
  /** The text size, 0.9–1.1 of the default. */
  fontScale?: number;
}

export const DEFAULT_PREFS: Prefs = { theme: "system", pinned: [] };

/** How preferences are stored: one value per key. */
export type PrefKey = "theme" | "locale" | "sidebar" | "dashboard" | "appearance";

/** An audit entry an app reported through bizsnap.audit.log, with what the Shell knows of its source. */
export interface ShellAuditEntry {
  action: string;
  target?: { type: string; id: string; label?: string };
  data?: Record<string, unknown>;
  appId: string;
  appVersion?: string;
  at: string;
}

export interface TokenResponse {
  access_token: string;
  expires_in: number;
  scope: string;
  gateway: string;
}

/** What the host backend pushes (GET /api/events), "resync" after the stream was lost for a while, and its state. */
export type ShellEvent =
  | { type: "catalog.changed"; data: { revision: number } }
  | { type: "permissions.changed"; data: { app: string; granted: string[]; revoked: string[] } }
  | { type: "notification"; data: NotificationInfo }
  | { type: "prefs.changed"; data: { keys: string[] } }
  | { type: "session.ended"; data: { reason: "logout" | "password" | "disabled" | string } }
  | { type: "resync"; data: Record<string, never> }
  /** Whether the stream is up (from the client, not the backend). */
  | { type: "connection"; data: { connected: boolean } };

/** A notification kept in the user's inbox (the platform app keeps them for 90 days). */
export type InboxItem = NotificationInfo & { level: string; read: boolean };

/** A page of the inbox, newest first; unread counts the whole inbox. */
export interface InboxPage {
  items: InboxItem[];
  unread: number;
  cursor?: string;
}

/** The host backend, as the Shell uses it. */
export interface ShellApi {
  session(): Promise<Session | null>;
  login(login: string, password: string): Promise<Session>;
  logout(): Promise<void>;
  changePassword(current: string, next: string): Promise<void>;
  /** PATCH /api/me: the user's own profile. */
  updateMe(patch: { name?: string; locale?: string; timeZone?: string }): Promise<UserInfo>;
  catalog(): Promise<Catalog>;
  prefs(): Promise<Prefs>;
  savePrefs(prefs: Prefs): Promise<Prefs>;
  /** Drops the user's own value of these keys: they follow the defaults of their roles again. */
  resetPrefs(keys: PrefKey[]): Promise<void>;
  appPermissions(appId: string): Promise<AppPermissions>;
  checkPermissions(appId: string, permissions: string[]): Promise<Record<string, boolean>>;
  grant(req: GrantRequest): Promise<PermissionResult>;
  revoke(appId: string, permissions?: string[]): Promise<void>;
  myPermissions(): Promise<AppPermissions[]>;
  /** Business audit entries apps reported from their front ends; resolves to those to send again. */
  audit(entries: ShellAuditEntry[]): Promise<ShellAuditEntry[] | void>;
  inbox(opts?: { unread?: boolean; limit?: number; cursor?: string }): Promise<InboxPage>;
  markRead(ids: string[] | "all"): Promise<void>;
  deleteNotification(id: string): Promise<void>;
  /** Subscribes to the pushed events; returns the unsubscribe function. */
  events(on: (e: ShellEvent) => void): () => void;
  /** azp from Graft's ctx.caller only; omitted when the Shell calls a backend itself. */
  rootstockToken(req: { azp?: string; target: string; narrow?: string }): Promise<TokenResponse>;
}
