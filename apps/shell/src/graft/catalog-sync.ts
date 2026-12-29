import type { CatalogApp } from "../api/types";

/** What CatalogSync needs of host.apps. */
export interface SyncTarget {
  list(): Promise<{ appId: string; contentHash: string; activeVersion: string; draftOf?: string }[]>;
  has(contentHash: string): Promise<boolean>;
  install(source: { url: string } | Uint8Array, opts: { expect: { contentHash: string; appId: string; version: string } }): Promise<{ appId: string; contentHash: string; activeVersion: string }>;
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
  /**
   * Downloads a package. Graft installs one package at a time, downloads included; given this, the downloads of
   * several apps overlap and Graft gets the bytes.
   */
  download?: (url: string) => Promise<Uint8Array>;
}

/**
 * Brings the browser's Graft registry in line with the catalog: every app at exactly the content the catalog names,
 * no app the catalog does not have. Graft refuses a download whose content differs (E_PACKAGE_MISMATCH) and writes
 * nothing then; content it has already is activated without a download.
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

  // Several downloads at a time: the dashboard waits for every app with a widget on it.
  const todo = apps.filter((a) => !only || only.has(a.appId));
  const done: SyncAction[] = new Array(todo.length);
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const i = next++;
      const app = todo[i]!;
      let a: SyncAction;
      try {
        a = await bring(target, app, installed.get(app.appId), opts.download);
      } catch (e) {
        a = { type: "failed", appId: app.appId, error: message(e) };
      }
      opts.onAction?.(a);
      done[i] = a;
    }
  };
  await Promise.all(Array.from({ length: Math.min(INSTALLS_AT_ONCE, todo.length) }, worker));
  out.push(...done);
  return out;
}

const INSTALLS_AT_ONCE = 4;

async function bring(target: SyncTarget, app: CatalogApp, current: { contentHash: string } | undefined, download: SyncOptions["download"]): Promise<SyncAction> {
  if (current?.contentHash === app.contentHash) return { type: "kept", appId: app.appId };
  const known = await target.has(app.contentHash);
  const source = known || !download ? { url: app.url } : await download(app.url);
  const got = await target.install(source, { expect: { contentHash: app.contentHash, appId: app.appId, version: app.version } });
  return { type: known ? "activated" : "installed", appId: app.appId, version: got.activeVersion };
}

/** Downloads a package with the page's credentials, as Graft would. */
export async function downloadPackage(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("GET " + url + " answered " + res.status);
  return new Uint8Array(await res.arrayBuffer());
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
