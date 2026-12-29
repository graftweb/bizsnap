/** A string shown to people: one string, or one per BCP 47 language tag ("zh-CN", "en"). */
export type Localized = string | Record<string, string>;

/**
 * A permission, in Rootstock's full names: "app:<appId>:<scope>", "app:<appId>:*" or "host:<scope>".
 * BizSnap uses the same names for the permissions of its Shell methods.
 */
export type Permission = string;

/** bizsnap.json: what a BizSnap App package contains and how the Shell embeds it. */
export interface BizSnapManifest {
  $schema?: string;
  /** Manifest format version. */
  bizsnap: 1;
  /** The package id. Every app id in the package starts with "<id>.". */
  id: string;
  /** Semantic version of the package. */
  version: string;
  name: Localized;
  description?: Localized;
  /** Path of the icon in the package. */
  icon?: string;
  requires?: PackageRequirements;
  apps: PackageApp[];
  routes?: RouteDecl[];
  widgets?: WidgetDecl[];
  shortcuts?: ShortcutDecl[];
  /** Permissions the package's apps use on behalf of users, with the reason shown when they are asked for. */
  delegated?: Record<Permission, DelegatedDecl>;
  /**
   * Descriptions of the package's own scopes ("app:<appId>:<scope>") shown to administrators, such as when they
   * edit roles, in their language. A scope without one shows the description in its rootstock.json.
   */
  scopes?: Record<Permission, ScopeDecl>;
  /** Scopes of the package's apps that apps of other packages may be granted: its public interface. */
  exports?: ExportsDecl;
  /** Suggested roles: permissions an administrator may map to BizSnap roles at install. */
  roles?: Record<string, RoleDecl>;
}

export interface PackageRequirements {
  /** A semver range of the BizSnap platform. */
  bizsnap?: string;
  /** A semver range of the design tokens the front ends were built with. */
  designTokens?: string;
  /** Packages this one depends on, by id, with a semver range. Its apps may call their exported scopes. */
  packages?: Record<string, string>;
}

export interface PackageApp {
  /** The app id, the same in its graft.json and rootstock.json. */
  id: string;
  /** Path of the app's front end (.graft) in the package. */
  graft?: string;
  /** Path of the app's backend (.rootstock) in the package. */
  rootstock?: string;
  /** The app's source code, kept for rebuilding it; never loaded. */
  source?: SourceDecl;
}

export interface SourceDecl {
  /** Path of a ZIP of the source in the package. */
  path: string;
  /** "sha256-<64 hex digits>" of the ZIP. */
  digest: string;
  /** The command that builds the app from its source. */
  build?: string;
}

/** Binds a Shell path to an app: the app's routes are the Shell URLs below it. */
export interface RouteDecl {
  /** Shell path prefix, such as "/crm": lowercase segments of letters, digits and "-". */
  path: string;
  /** The app shown in the main area. */
  app: string;
  /** The app route prefix that is bound. Default "/". */
  scope?: string;
  /** Mirror the app's document title into the Shell. Default true. */
  title?: boolean;
  /** Shell query parameters that stay the Shell's. */
  hostParams?: string[];
}

/** A grid size: [columns of 12, rows]. */
export type GridSize = [columns: number, rows: number];

export interface WidgetDecl {
  /** Unique in the package: lowercase letters, digits and "-". */
  id: string;
  app: string;
  /** The app route that renders the widget. */
  route: string;
  title: Localized;
  description?: Localized;
  size?: { default?: GridSize; min?: GridSize; max?: GridSize };
  /** Path of a JSON Schema in the package for the widget's settings, given to the app as params.config. */
  config?: { schema: string };
  /** The widget is offered only to users who have all of these. */
  permissions?: Permission[];
}

export interface ShortcutDecl {
  /** Unique in the package: lowercase letters, digits and "-". */
  id: string;
  title: Localized;
  icon?: string;
  /** A Shell path below one of the package's routes, with an optional query and fragment. */
  path: string;
  /** A group on the Apps screen. */
  group?: Localized;
  /** The shortcut is offered only to users who have all of these. */
  permissions?: Permission[];
}

export interface DelegatedDecl {
  reason: Localized;
}

export interface ScopeDecl {
  description: Localized;
}

export interface ExportsDecl {
  /** Full names ("app:<appId>:<scope>") of scopes of this package's apps. */
  scopes?: Permission[];
}

export interface RoleDecl {
  name?: Localized;
  permissions: Permission[];
}

export interface ManifestIssue {
  severity: "error" | "warning";
  /** Dotted path of the field, such as "widgets[0].size.min", or "apps/acme.crm.web.graft" for a file. */
  path: string;
  code: string;
  message: string;
  hint?: string;
}
