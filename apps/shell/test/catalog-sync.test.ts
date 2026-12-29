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
  const hash = (a: Installed) => a.versions.find((v) => v.version === a.activeVersion)!.contentHash;
  const target: SyncTarget = {
    async list() {
      return [...reg.values()].map((a) => ({ appId: a.appId, contentHash: hash(a), activeVersion: a.activeVersion, ...(a.draftOf ? { draftOf: a.draftOf } : {}) }));
    },
    async versions(appId) {
      const a = reg.get(appId)!;
      return a.versions.map((v) => ({ ...v, active: v.version === a.activeVersion }));
    },
    async install({ url }) {
      const s = served[url]!;
      const a = reg.get(s.appId) ?? { appId: s.appId, activeVersion: s.version, versions: [] };
      if (!a.versions.some((v) => v.version === s.version)) a.versions.push({ version: s.version, contentHash: s.contentHash });
      a.activeVersion = s.version;
      reg.set(s.appId, a);
      return { appId: s.appId, contentHash: s.contentHash, activeVersion: s.version };
    },
    async setActiveVersion(appId, version) {
      reg.get(appId)!.activeVersion = version;
    },
    async uninstall(appId) {
      reg.delete(appId);
    },
  };
  return { target, reg, hash };
}

const app = (appId: string, version: string, contentHash: string): CatalogApp => ({ appId, version, contentHash, url: "/p/" + appId + "@" + version, hasBackend: false });

describe("syncCatalog", () => {
  it("keeps, activates, installs and removes to match the catalog", async () => {
    const { target, reg } = fakeTarget(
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
  });

  it("refuses a download whose content is not the catalog's and restores the previous version", async () => {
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
});
