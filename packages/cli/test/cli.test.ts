import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { unpack } from "@bizsnap/manifest";
import { check, packDir } from "../src/index.js";

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "bizsnap-"));
  await mkdir(join(dir, "apps"));
  await mkdir(join(dir, "assets"));
  await writeFile(join(dir, "bizsnap.json"), JSON.stringify({
    bizsnap: 1, id: "acme.notes", version: "0.1.0", name: "Notes", icon: "assets/icon.svg",
    apps: [{ id: "acme.notes.web", graft: "apps/acme.notes.web.graft" }],
    routes: [{ path: "/notes", app: "acme.notes.web" }],
  }));
  await writeFile(join(dir, "assets", "icon.svg"), "<svg/>");
  await writeFile(join(dir, "assets", "extra.txt"), "x");
  const graft = zipSync({ "graft.json": strToU8(JSON.stringify({ graft: 1, id: "acme.notes.web", version: "0.1.0", routing: { bindable: true } })), "index.html": strToU8("<!doctype html>") });
  await writeFile(join(dir, "apps", "acme.notes.web.graft"), graft);
  return dir;
}

describe("bizsnap pack", () => {
  it("packs a checked directory", async () => {
    const dir = await fixture();
    const { result, file } = await packDir(dir);
    expect(result.ok).toBe(true);
    expect(file).toBe(join(dir, "acme.notes-0.1.0.bizsnap"));
    const files = unpack(new Uint8Array(await readFile(file!)));
    expect([...files.keys()].sort()).toEqual(["apps/acme.notes.web.graft", "assets/extra.txt", "assets/icon.svg", "bizsnap.json"]);
    expect((await check(file!)).ok).toBe(true);
  });

  it("writes nothing when the check fails", async () => {
    const dir = await fixture();
    await writeFile(join(dir, "bizsnap.json"), JSON.stringify({ bizsnap: 1, id: "acme.notes", version: "0.1.0", name: "Notes", apps: [{ id: "acme.notes.web", graft: "apps/missing.graft" }] }));
    const { result, file } = await packDir(dir);
    expect(result.ok).toBe(false);
    expect(file).toBeUndefined();
    expect(result.issues.map((i) => i.code)).toContain("missing-file");
  });
});
