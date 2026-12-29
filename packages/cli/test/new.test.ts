import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateManifest } from "@bizsnap/manifest";
import { idFromName, listTemplates, newApp, repositoryOf } from "../src/index.js";

const templates = fileURLToPath(new URL("../../../templates/", import.meta.url));

async function target(name = "my-app") {
  return join(await mkdtemp(join(tmpdir(), "bizsnap-new-")), name);
}

async function texts(dir: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const walk = async (d: string) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else out.set(relative(dir, p).split("\\").join("/"), await readFile(p, "utf8"));
    }
  };
  await walk(dir);
  return out;
}

describe("bizsnap new", () => {
  it("lists the templates", async () => {
    expect(await listTemplates(templates)).toEqual(["app-routed", "app-single", "backend", "fullstack"]);
  });

  it("knows where the unpublished @bizsnap/* packages resolve: the repository's workspaces", async () => {
    const root = fileURLToPath(new URL("../../..", import.meta.url)).replace(/[\\/]$/, "");
    expect(await repositoryOf(join(root, "examples", "my-app"))).toEqual({ root, workspace: true });
    expect(await repositoryOf(join(root, "examples", "a", "b"))).toEqual({ root, workspace: false });
    expect(await repositoryOf(await target())).toEqual({ root, workspace: false });
  });

  it("makes ids from directory names", () => {
    expect(idFromName("Acme Orders")).toBe("acme.orders");
    expect(idFromName("--my_app--")).toBe("my.app");
  });

  for (const template of ["app-routed", "app-single", "backend", "fullstack"]) {
    it("creates an app from " + template, async () => {
      const dir = await target();
      const res = await newApp({ template, dir, id: "acme.orders2", name: "Orders", templates });
      const files = await texts(dir);
      for (const [path, text] of files) expect(text, path).not.toMatch(/example\.(orders|pending|stock|inventory)/);
      expect([...files.keys()].some((p) => /^(dist|apps|backends|node_modules)\//.test(p))).toBe(false);
      expect(files.get(".gitignore")).toContain("node_modules/");

      const manifest = JSON.parse(files.get("bizsnap.json")!);
      expect(manifest.id).toBe("acme.orders2");
      expect(Object.values(manifest.name)).toEqual(Object.keys(manifest.name).map(() => "Orders"));
      expect(manifest.apps.map((a: { id: string }) => a.id)).toEqual(res.apps);
      expect(res.apps.every((a) => a.startsWith("acme.orders2."))).toBe(true);
      expect(validateManifest(manifest).ok).toBe(true);

      const pkg = JSON.parse(files.get("package.json")!);
      expect(pkg.name).toBe("my-app");
      if (files.has("public/graft.json")) {
        const graft = JSON.parse(files.get("public/graft.json")!);
        expect(graft.id).toBe(res.apps[0]);
        expect(graft.name).toBe("Orders");
      }
      if (manifest.routes) {
        expect(res.route).toBe("/orders2");
        expect(manifest.routes[0].path).toBe("/orders2");
      } else {
        expect(res.route).toBeUndefined();
      }
    });
  }

  it("renames the Shell path where it stands alone", async () => {
    const dir = await target();
    await newApp({ template: "app-routed", dir, id: "acme.sales", route: "/sales/orders", templates });
    const files = await texts(dir);
    expect(JSON.parse(files.get("bizsnap.json")!).routes[0].path).toBe("/sales/orders");
    expect([...files.values()].join("\n")).not.toMatch(/(?<![\w.-])\/orders(?![\w-])/);
  });

  it("pins @bizsnap dependencies to the given version", async () => {
    const dir = await target();
    await newApp({ template: "fullstack", dir, id: "acme.stock", bizsnapVersion: "^1.2.3", templates });
    const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies } as Record<string, string>;
    const bizsnap = Object.entries(deps).filter(([k]) => k.startsWith("@bizsnap/"));
    expect(bizsnap.length).toBeGreaterThan(0);
    expect(bizsnap.every(([, v]) => v === "^1.2.3")).toBe(true);
  });

  it("refuses a non-empty directory, an unknown template and a bad id", async () => {
    const dir = await target();
    await newApp({ template: "app-single", dir, id: "acme.a", templates });
    await expect(newApp({ template: "app-single", dir, id: "acme.b", templates })).rejects.toThrow(/not empty/);
    await expect(newApp({ template: "nope", dir: await target(), templates })).rejects.toThrow(/unknown template/);
    await expect(newApp({ template: "app-single", dir: await target(), id: "Acme!", templates })).rejects.toThrow(/valid app id/);
    expect(existsSync(dir)).toBe(true);
  });

  it("uses the directory name by default", async () => {
    const dir = await target("Acme Orders");
    const res = await newApp({ template: "app-routed", dir, templates });
    expect(res.id).toBe("acme.orders");
    expect(res.route).toBe("/orders");
  });
});
