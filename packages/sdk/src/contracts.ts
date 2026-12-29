import { defineContract, event, method } from "@graftweb/protocol";

/**
 * The methods and events the Shell offers every Mini App, as Graft contracts. In an app:
 *
 *   const nav = app.remote("host", Nav);
 *   await nav.open({ path: "/crm/deals/42" });
 *
 * The Shell implements them with host.expose(Contract, impl). A Mini App calls them with app.remote("host", …) or,
 * in React, useRemote("host", …). The caller's identity is the one Graft's router writes; arguments are checked.
 */

/** What the Shell tells a Mini App about the signed-in user. Display data only: never a credential. */
export interface UserInfo {
  id: string;
  name: string;
  email?: string;
  avatarUrl?: string;
  /** BCP 47 language tag, such as "zh-CN". */
  locale: string;
  /** IANA time zone, such as "Asia/Shanghai". */
  timeZone: string;
  /** Ids of the user's BizSnap roles. */
  roles: string[];
  /** The tenant (company) the user is signed in to. */
  tenant: { id: string; name: string };
}

export const User = defineContract("bizsnap.user", {
  methods: {
    /** The signed-in user. */
    me: method<() => UserInfo>(),
  },
});

/** Where to go: a Shell path (with an optional query and fragment), or an app's route by app id. */
export type NavTarget = { path: string } | { app: string; route?: string };

export interface NavOptions {
  /** Replace the current history entry instead of adding one. */
  replace?: boolean;
  /** Open in a new browser tab. */
  newTab?: boolean;
  /**
   * Open in the Shell's side panel, over the current page (on phones it covers the screen): for details and quick
   * forms. The target must be a route of an app; the page under the panel stays where it is.
   */
  panel?: boolean;
}

export const Nav = defineContract("bizsnap.nav", {
  methods: {
    /** Go to another app or a Shell page. Within its own routes an app uses its router as usual. */
    open: method<(target: NavTarget, options?: NavOptions) => void>(),
    /** The Shell URL of a target, for links an app shows (href) and copies. */
    hrefFor: method<(target: NavTarget) => string>(),
    /** Closes the side panel, for instance once the form in it is saved. */
    closePanel: method<() => void>(),
  },
});

export type ToastLevel = "info" | "success" | "warning" | "error";

export interface ToastOptions {
  title: string;
  description?: string;
  level?: ToastLevel;
  /** A button on the toast; toast() resolves with true when it is pressed. */
  action?: { label: string };
  /** Milliseconds; 0 keeps it until it is dismissed. Default 5000. */
  durationMs?: number;
}

export interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Style the confirm button as dangerous. */
  destructive?: boolean;
}

export interface ShortcutInfo {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

export const Ui = defineContract("bizsnap.ui", {
  methods: {
    /** A toast drawn by the Shell, above every app. Resolves when it closes: true if its action was pressed. */
    toast: method<(options: ToastOptions) => boolean>(),
    /** A modal confirmation drawn by the Shell over the whole page. Resolves with the user's answer. */
    confirm: method<(options: ConfirmOptions) => boolean>(),
    /**
     * A key press the app saw while it had the focus, for the Shell's global shortcuts (⌘K, Esc …).
     * Resolves with true when the Shell handled it.
     */
    shortcut: method<(key: ShortcutInfo) => boolean>(),
  },
});

export interface PermissionResult {
  granted: string[];
  denied: string[];
}

export interface PermissionChange {
  granted: string[];
  revoked: string[];
}

export const Perm = defineContract("bizsnap.perm", {
  methods: {
    /** Which of these permissions the app has for the user now; never asks. */
    check: method<(permissions: string[]) => Record<string, boolean>>(),
    /**
     * Asks the user, in a dialog the Shell draws, for the permissions the app does not have yet. Permissions the
     * administrator or the user already allowed are granted silently. Call it with timeoutMs: 0: it waits for the user.
     */
    request: method<(permissions: string[], options?: { reason?: string }) => PermissionResult>(),
  },
  events: {
    /** The app's permissions for the user changed (allowed in a dialog, or revoked in the settings). */
    changed: event<PermissionChange>(),
  },
});

export interface NotificationInfo {
  id: string;
  title: string;
  body?: string;
  /** Where the notification leads, as a Shell path. */
  path?: string;
  /** The app that sent it. */
  appId: string;
  createdAt: string;
}

export const Notify = defineContract("bizsnap.notify", {
  events: {
    /** A notification for the user arrived. The Shell shows it; an app may refresh what it concerns. */
    received: event<NotificationInfo>(),
  },
});

export interface AuditEntry {
  /** What happened, as "<object>.<verb>", such as "deal.approve". */
  action: string;
  /** What it happened to, such as { type: "deal", id: "42" }. */
  target?: { type: string; id: string; label?: string };
  /** Details, kept as JSON (at most 8 KiB). */
  data?: Record<string, unknown>;
}

export const Audit = defineContract("bizsnap.audit", {
  methods: {
    /**
     * Records an entry in the business audit log. The Shell adds who did it and which app and version reported
     * it. Prefer recording on the backend, where the change happens.
     */
    log: method<(entry: AuditEntry) => void>(),
  },
});

/** What the Shell passes a widget as app.context.params. */
export interface WidgetParams {
  /** The widget id of the package's bizsnap.json. */
  widget: string;
  /** This placement of the widget on a dashboard. */
  placement: string;
  /** Its settings, as its config schema describes. */
  config: Record<string, unknown>;
  /** Its size in grid cells. */
  size: { columns: number; rows: number };
}

export const Widget = defineContract("bizsnap.widget", {
  methods: {
    /** Replaces the title the Shell shows on the widget's frame. null restores the declared one. */
    setTitle: method<(title: string | null) => void>(),
    /** A small count or label on the widget's frame; null removes it. */
    setBadge: method<(badge: string | null) => void>(),
    /** Opens the widget's settings in the Shell. */
    openSettings: method<() => void>(),
  },
});

/** Every contract of the Shell, for host.expose and describeForAI. */
export const SHELL_CONTRACTS = [User, Nav, Ui, Perm, Notify, Audit, Widget] as const;
