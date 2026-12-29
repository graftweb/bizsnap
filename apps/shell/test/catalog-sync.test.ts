import { GraftError } from "@graftweb/protocol";
import { describe, expect, it } from "vitest";
import type { CatalogApp } from "../src/api/types";
import { syncCatalog, type SyncTarget } from "../src/graft/catalog-sync";

interface Installed {
  appId: string;
  activeVersion: string;
  versions: { version: string; contentHash: string }[];
  draftOf?: string;
}

/** An in-memory host.apps; downloads give what served says each URL holds. */
function fakeTarget(apps: Installed[], served: Record<string, { appId: string; version: string; contentHash: string }>) {
  const reg = new Map(apps.map((a) => [a.appId, a]));
  const downloads: string[] = [];
  const hash = (a: Installed) => a.versions.find((v) => v.version === a.activeVersion)!.contentHash;
  const target: SyncTarget = {
    async list() {
      return [...reg.values()].map((a) => ({ appId: a.appId, contentHash: hash(a), activeVersion: a.activeVersion, ...(a.draftOf ? { draftOf: a.draftOf } : {}) }));
    },
    async has(contentHash) {
      return [...reg.values()].some((a) => a.versions.some((v) => v.contentHash === contentHash));
    },
    // Like Graft's install with expect: content it has is activated without a download; other content is refused.
    async install(source, { expect: e }) {
      const url = source instanceof Uint8Array ? new TextDecoder().decode(source) : source.url;
      const have = reg.get(e.appId)?.versions.find((v) => v.contentHash === e.contentHash);
      if (have) {
        reg.get(e.appId)!.activeVersion = have.version;
        return { appId: e.appId, contentHash: e.contentHash, activeVersion: have.version };
      }
      downloads.push(url);
      const s = served[url]!;
      if (s.appId !== e.appId || s.contentHash !== e.contentHash || s.version !== e.version) throw new GraftError("E_PACKAGE_MISMATCH", "not the expected package");
      const a = reg.get(s.appId) ?? { appId: s.appId, activeVersion: s.version, versions: [] };
      a.versions.push({ version: s.version, contentHash: s.contentHash });
      a.activeVersion = s.version;
      reg.set(s.appId, a);
      return { appId: s.appId, contentHash: s.contentHash, activeVersion: s.version };
    },
    async uninstall(appId) {
      reg.delete(appId);
    },
  };
  return { target, reg, hash, downloads };
}

const app = (appId: string, version: string, contentHash: string): CatalogApp => ({ appId, version, contentHash, url: "/p/" + appId + "@" + version, hasBackend: false });

describe("syncCatalog", () => {
  it("keeps, activates, installs and removes to match the catalog", async () => {
    const { target, reg, downloads } = fakeTarget(
      [
        { appId: "a.web", activeVersion: "1", versions: [{ version: "1", contentHash: "a1" }] },
        { appId: "b.web", activeVersion: "2", versions: [{ version: "1", contentHash: "b1" }, { version: "2", contentHash: "b2" }] },
        { appId: "gone.web", activeVersion: "1", versions: [{ version: "1", contentHash: "g1" }] },
        { appId: "a.web--draft-1", activeVersion: "1", versions: [{ version: "1", contentHash: "d1" }], draftOf: "a.web" },
      ],
      { "/p/c.web@1": { appId: "c.web", version: "1", contentHash: "c1" } },
    );
    const actions = await syncCatalog(target, [app("a.web", "1", "a1"), app("b.web", "1", "b1"), app("c.web", "1", "c1")]);
    expect(actions).toEqual([
      { type: "removed", appId: "gone.web" },
      { type: "kept", appId: "a.web" },
      { type: "activated", appId: "b.web", version: "1" },
      { type: "installed", appId: "c.web", version: "1" },
    ]);
    expect([...reg.keys()].sort()).toEqual(["a.web", "a.web--draft-1", "b.web", "c.web"]);
    expect(downloads).toEqual(["/p/c.web@1"]);
  });

  it("keeps the previous version when a download is not the catalog's", async () => {
    const { target, reg, hash } = fakeTarget(
      [{ appId: "a.web", activeVersion: "1", versions: [{ version: "1", contentHash: "a1" }] }],
      { "/p/a.web@2": { appId: "a.web", version: "2", contentHash: "tampered" } },
    );
    const [action] = await syncCatalog(target, [app("a.web", "2", "a2")]);
    expect(action?.type).toBe("failed");
    expect(hash(reg.get("a.web")!)).toBe("a1");
  });

  it("removes a first install that is not what the catalog names", async () => {
    const { target, reg } = fakeTarget([], { "/p/a.web@1": { appId: "other.web", version: "1", contentHash: "x" } });
    const [action] = await syncCatalog(target, [app("a.web", "1", "a1")]);
    expect(action?.type).toBe("failed");
    expect(reg.size).toBe(0);
  });

  it("brings only the given apps up to date", async () => {
    const { target } = fakeTarget([], {
      "/p/a.web@1": { appId: "a.web", version: "1", contentHash: "a1" },
      "/p/b.web@1": { appId: "b.web", version: "1", contentHash: "b1" },
    });
    const actions = await syncCatalog(target, [app("a.web", "1", "a1"), app("b.web", "1", "b1")], { only: ["b.web"] });
    expect(actions.map((a) => a.appId)).toEqual(["b.web"]);
  });

  it("downloads several apps at a time, and reports in catalog order", async () => {
    const fetched: string[] = [];
    const download = async (url: string) => (fetched.push(url), new TextEncoder().encode(url));
    const { target } = fakeTarget([], {
      "/p/a.web@1": { appId: "a.web", version: "1", contentHash: "a1" },
      "/p/b.web@1": { appId: "b.web", version: "1", contentHash: "b1" },
    });
    const started: string[] = [];
    const release: (() => void)[] = [];
    const install = target.install.bind(target);
    target.install = async (src, o) => {
      started.push(o.expect.appId);
      await new Promise<void>((r) => release.push(r));
      return install(src, o);
    };
    const run = syncCatalog(target, [app("a.web", "1", "a1"), app("b.web", "1", "b1")], { download });
    await new Promise((r) => setTimeout(r, 0));
    expect(started).toEqual(["a.web", "b.web"]);
    release.reverse().forEach((r) => r());
    expect((await run).map((a) => a.appId + ":" + a.type)).toEqual(["a.web:installed", "b.web:installed"]);
    expect(fetched).toEqual(["/p/a.web@1", "/p/b.web@1"]);
  });
});
