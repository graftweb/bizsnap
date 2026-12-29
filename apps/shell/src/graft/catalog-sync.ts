import type { CatalogApp } from "../api/types";

/** What CatalogSync needs of host.apps. */
export interface SyncTarget {
  list(): Promise<{ appId: string; contentHash: string; activeVersion: string; draftOf?: string }[]>;
  versions(appId: string): Promise<{ version: string; contentHash: string; active: boolean }[]>;
  install(source: { url: string }): Promise<{ appId: string; contentHash: string; activeVersion: string }>;
  setActiveVersion(appId: string, version: string): Promise<void>;
  uninstall(appId: string, opts?: { deleteStorage?: boolean; purgeRuntime?: boolean }): Promise<void>;
}

export type SyncAction =
  | { type: "kept"; appId: string }
  | { type: "activated"; appId: string; version: string }
  | { type: "installed"; appId: string; version: string }
  | { type: "removed"; appId: string }
  | { type: "failed"; appId: string; error: string };

export interface SyncOptions {
  /** Only bring these apps up to date now (the rest later); removals still apply to every app. */
  only?: Iterable<string>;
  /** Apps not in the catalog that must stay (drafts are always kept). */
  keep?: (appId: string) => boolean;
  /** Called for each action, as it happens. */
  onAction?: (action: SyncAction) => void;
}

/**
 * Brings the browser's Graft registry in line with the catalog: every app at exactly the content the catalog names,
 * no app the catalog does not have. A download whose content differs from what the catalog names is refused and
 * the previous version restored: Graft cannot pin the hash of a download, so the Shell checks it afterwards.
 */
export async function syncCatalog(target: SyncTarget, apps: readonly CatalogApp[], opts: SyncOptions = {}): Promise<SyncAction[]> {
  const out: SyncAction[] = [];
  const report = (a: SyncAction) => {
    out.push(a);
    opts.onAction?.(a);
  };
  const installed = new Map((await target.list()).map((a) => [a.appId, a]));
  const wanted = new Map(apps.map((a) => [a.appId, a]));
  const only = opts.only ? new Set(opts.only) : undefined;

  for (const [appId, app] of installed) {
    if (wanted.has(appId) || app.draftOf || opts.keep?.(appId)) continue;
    try {
      await target.uninstall(appId, { purgeRuntime: true });
      report({ type: "removed", appId });
    } catch (e) {
      report({ type: "failed", appId, error: message(e) });
    }
  }

  for (const app of apps) {
    if (only && !only.has(app.appId)) continue;
    try {
      report(await bring(target, app, installed.get(app.appId)));
    } catch (e) {
      report({ type: "failed", appId: app.appId, error: message(e) });
    }
  }
  return out;
}

async function bring(target: SyncTarget, app: CatalogApp, current: { contentHash: string; activeVersion: string } | undefined): Promise<SyncAction> {
  if (current?.contentHash === app.contentHash) return { type: "kept", appId: app.appId };
  if (current) {
    const known = (await target.versions(app.appId)).find((v) => v.contentHash === app.contentHash);
    if (known) {
      await target.setActiveVersion(app.appId, known.version);
      return { type: "activated", appId: app.appId, version: known.version };
    }
  }
  const got = await target.install({ url: app.url });
  if (got.appId !== app.appId || got.contentHash !== app.contentHash) {
    // Not what the catalog vouched for: undo it.
    if (got.appId !== app.appId) await target.uninstall(got.appId).catch(() => undefined);
    else if (current) await target.setActiveVersion(app.appId, current.activeVersion).catch(() => undefined);
    else await target.uninstall(app.appId).catch(() => undefined);
    throw new Error("the package at " + app.url + " is " + got.appId + "@" + got.contentHash.slice(0, 12) + ", not the catalog's " + app.appId + "@" + app.contentHash.slice(0, 12));
  }
  return { type: "installed", appId: app.appId, version: got.activeVersion };
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
