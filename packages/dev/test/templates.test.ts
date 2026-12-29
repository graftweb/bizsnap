import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateManifest as validateGraft } from "@graftweb/protocol/manifest";
import { validateManifest } from "@bizsnap/manifest";

// Every template's and example's bizsnap.json and graft.json are valid, and agree with each other.
const packagesIn = (path: string) => {
  const dir = new URL(path, import.meta.url);
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && readdirSync(new URL(d.name, dir)).includes("bizsnap.json"))
    .map((d) => new URL(d.name + "/", dir));
};
const templates = packagesIn("../../../templates/");
const examples = packagesIn("../../../examples/");
const json = (pkg: URL, f: string) => JSON.parse(readFileSync(new URL(f, pkg), "utf8"));
const name = (pkg: URL) => pkg.pathname.split("/").slice(-3, -1).join("/");

describe("templates and examples", () => {
  it("exist", () => {
    expect(templates.length).toBeGreaterThanOrEqual(4);
    expect(examples.length).toBeGreaterThanOrEqual(1);
  });

  for (const pkg of [...templates, ...examples]) {
    it(name(pkg) + ": manifests are valid and agree", () => {
      const b = validateManifest(json(pkg, "bizsnap.json"));
      expect(b.issues.filter((i) => i.severity === "error")).toEqual([]);
      if (!b.ok) return;
      const front = b.manifest.apps.find((a) => a.graft);
      if (!front) return; // a backend-only package
      const g = json(pkg, "public/graft.json");
      const gv = validateGraft(g);
      expect(gv.ok, JSON.stringify(gv)).toBe(true);
      expect(g.routing?.bindable).toBe(true);
      const app = b.manifest.apps.find((a) => a.id === g.id);
      expect(app?.graft).toBe("apps/" + g.id + ".graft");
      expect(g.version).toBe(json(pkg, "package.json").version);
    });
  }
});
