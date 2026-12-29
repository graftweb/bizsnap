/*
 * The host backend's admin API (services/host/API.md §7), as the administration pages use it. Field names follow
 * that document.
 */
import type { BizSnapManifest, Localized, ManifestIssue } from "@bizsnap/manifest";

export type { Localized, ManifestIssue };

export interface Page<T> {
  items: T[];
  cursor?: string;
}

export interface AdminUser {
  id: string;
  login: string;
  name: string;
  email?: string;
  roles: string[];
  orgUnits: string[];
  status: "active" | "disabled";
  mustChangePassword: boolean;
  createdAt: string;
  lastLoginAt?: string;
  revision: number;
}

export interface NewUser {
  login: string;
  name: string;
  email?: string;
  password: string;
  roles?: string[];
  orgUnits?: string[];
}

export interface UserChange {
  revision: number;
  name?: string;
  email?: string | null;
  status?: "active" | "disabled";
  roles?: string[];
  orgUnits?: string[];
}

export interface Role {
  id: string;
  name: Localized;
  description?: Localized;
  permissions: string[];
  builtin: boolean;
  source?: { package: string; role: string };
  revision: number;
}

export interface PermissionChoice {
  permission: string;
  app?: string;
  description?: Localized;
}

export interface OrgUnit {
  id: string;
  name: string;
  parentId?: string;
  members: number;
}

export type InstallStatus = "installing" | "installed" | "upgrading" | "failed" | "uninstalling";

export interface PackageSummary {
  id: string;
  name: Localized;
  iconUrl?: string;
  installed?: { version: string; installedAt: string; status: InstallStatus };
  versions: string[];
}

export interface PlanPermission {
  appId: string;
  permission: string;
  new: boolean;
  kind: "app" | "delegate";
  /** Approved for the installed version. */
  approved?: boolean;
}

export interface InstallPlan {
  package: { id: string; version: string; name: Localized };
  from?: string;
  apps: { appId: string; frontEnd: boolean; backEnd: boolean; change: "add" | "update" | "remove" | "same" }[];
  appPermissions: PlanPermission[];
  needsApproval: PlanPermission[];
  delegated: (PlanPermission & { reason?: Localized; preTrustable: boolean; preTrusted?: boolean })[];
  secrets: { appId: string; name: string; required: boolean; reason?: string; set: boolean }[];
  resources: { appId: string; binding: string; type: string; quota?: number | string }[];
  roles: { id: string; name?: Localized; permissions: string[] }[];
  routes: { path: string; app: string; conflict?: string }[];
  missingDependencies: { id: string; range: string; installed?: string }[];
  frontEnd: { appId: string; uses: string[]; permissions: string[]; csp?: unknown }[];
  issues: ManifestIssue[];
  blocking: string[];
}

export interface UploadResult {
  id: string;
  version: string;
  issues: ManifestIssue[];
  plan: InstallPlan;
}

export interface InstallRequest {
  version: string;
  /** "<appId> <permission>" of needsApproval entries the administrator approves. */
  approve?: string[];
  /** "<appId> <permission>" of delegated permissions trusted for every user. */
  preTrusted?: string[];
  secrets?: Record<string, Record<string, string>>;
  quotas?: Record<string, Record<string, number>>;
  createRoles?: string[];
}

export interface JobStep {
  name: string;
  appId?: string;
  status: "pending" | "running" | "done" | "failed" | "skipped";
  error?: { code: string; message: string };
}

export interface InstallJob {
  id: string;
  package: string;
  version: string;
  from?: string;
  kind: "install" | "upgrade" | "rollback" | "uninstall";
  status: "running" | "succeeded" | "failed" | "compensated";
  steps: JobStep[];
  startedAt: string;
  endedAt?: string;
}

export type AuditSource = "host" | "platform" | "business";

export interface AuditRecord {
  id: string;
  at: string;
  source: AuditSource;
  action: string;
  /** name: an app's is localized. */
  actor: { type: "user" | "app" | "operator" | "system"; id?: string; name?: Localized };
  appId?: string;
  chain?: string[];
  target?: { type: string; id: string; label?: string };
  data?: Record<string, unknown>;
  ip?: string;
}

export interface AuditQuery {
  source?: AuditSource;
  action?: string;
  actor?: string;
  app?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: number;
}

export interface PrefDefault {
  key: string;
  role?: string;
  value: unknown;
  updatedAt: string;
}

export interface TenantSettings {
  defaultLocale: string;
  defaultTimeZone: string;
  tokenTtlSeconds: number;
}

export interface AdminTenant {
  id: string;
  name: string;
  logoUrl?: string;
  brandColor?: string;
  settings: TenantSettings;
}

export interface PackageDetail extends PackageSummary {
  manifest: BizSnapManifest;
}

/** Rootstock's views, passed through by the host (logs, metrics, deployments, usage); kept loose here. */
export type RootstockView = Record<string, unknown>;
