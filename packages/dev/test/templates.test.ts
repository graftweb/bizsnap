import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateManifest as validateGraft } from "@graftweb/protocol/manifest";
import { validateManifest } from "@bizsnap/manifest";

// Every template's bizsnap.json and graft.json are valid, and agree with each other.
const dir = new URL("../../../templates/", import.meta.url);
const templates = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && readdirSync(new URL(d.name, dir)).includes("bizsnap.json"));
const json = (t: string, f: string) => JSON.parse(readFileSync(new URL(t + "/" + f, dir), "utf8"));

describe("templates", () => {
  it("exist", () => expect(templates.length).toBeGreaterThanOrEqual(2));

  for (const { name } of templates) {
    it(name + ": manifests are valid and agree", () => {
      const b = validateManifest(json(name, "bizsnap.json"));
      expect(b.issues.filter((i) => i.severity === "error")).toEqual([]);
      if (!b.ok) return;
      const front = b.manifest.apps.find((a) => a.graft);
      if (!front) return; // a backend-only package
      const g = json(name, "public/graft.json");
      const gv = validateGraft(g);
      expect(gv.ok, JSON.stringify(gv)).toBe(true);
      expect(g.routing?.bindable).toBe(true);
      const app = b.manifest.apps.find((a) => a.id === g.id);
      expect(app?.graft).toBe("apps/" + g.id + ".graft");
      expect(g.version).toBe(json(name, "package.json").version);
    });
  }
});
