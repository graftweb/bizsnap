import { describe, expect, it, vi } from "vitest";
import { PlatformPrefs, prefsFrom, sendAudit } from "../src/api/platform";
import type { ShellAuditEntry } from "../src/api/types";
import { DEFAULT_PREFS } from "../src/api/types";
import { AuditSink } from "../src/graft/audit";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** An in-memory /prefs with revisions, as the platform app keeps them. */
function fakePlatform(initial: Record<string, unknown> = {}, defaults: Record<string, unknown> = {}) {
  const rows = new Map(Object.entries(initial).map(([key, value]) => [key, { key, value, revision: 1 }]));
  const puts: { key: string; body: { value: unknown; revision?: number } }[] = [];
  const backend = {
    fetch: vi.fn(async (path: string, init: RequestInit = {}) => {
      if (path === "/prefs") return json(200, { items: [...rows.values()] });
      const d = /^\/prefs\/defaults\?key=(\w+)$/.exec(path);
      if (d) return json(200, { items: d[1]! in defaults ? [{ role: "member", value: defaults[d[1]!] }] : [] });
      const m = /^\/prefs\/(\w+)$/.exec(path);
      if (m && init.method === "PUT") {
        const body = JSON.parse(init.body as string) as { value: unknown; revision?: number };
        puts.push({ key: m[1]!, body });
        const row = rows.get(m[1]!);
        if (row && body.revision !== row.revision) return json(409, { error: { code: "E_CONFLICT", message: "revision" } });
        const next = { key: m[1]!, value: body.value, revision: (row?.revision ?? 0) + 1 };
        rows.set(m[1]!, next);
        return json(200, next);
      }
      return json(404, {});
    }),
  };
  return { backend, rows, puts };
}

describe("prefsFrom", () => {
  it("takes valid values and leaves the rest at their defaults", () => {
    expect(prefsFrom({ theme: "dark", locale: "en", sidebar: { pinned: ["a/b", 3], collapsed: true }, dashboard: { items: [] } })).toEqual({
      theme: "dark",
      locale: "en",
      pinned: ["a/b"],
      sidebarCollapsed: true,
      dashboard: [],
    });
    expect(prefsFrom({ theme: "neon", sidebar: "x", appearance: { density: "huge", fontScale: 3 } })).toEqual(DEFAULT_PREFS);
    expect(prefsFrom({ appearance: { density: "compact", fontScale: 1.1 } })).toMatchObject({ density: "compact", fontScale: 1.1 });
  });
});

describe("PlatformPrefs", () => {
  it("loads the user's values, with the role defaults where the user has none", async () => {
    const { backend } = fakePlatform({ theme: "dark" }, { sidebar: { pinned: ["crm/deals"] } });
    const p = await new PlatformPrefs(backend).load();
    expect(p.theme).toBe("dark");
    expect(p.pinned).toEqual(["crm/deals"]);
  });

  it("takes a published theme where the user has chosen none", async () => {
    const { backend } = fakePlatform({}, { theme: "dark", dashboard: { items: [] } });
    expect((await new PlatformPrefs(backend).load()).theme).toBe("dark");
    const own = fakePlatform({ theme: "light" }, { theme: "dark" });
    expect((await new PlatformPrefs(own.backend).load()).theme).toBe("light");
  });

  it("asks for the defaults together with the user's values", async () => {
    const { backend } = fakePlatform({ theme: "dark" });
    const fetch = backend.fetch.getMockImplementation()!;
    let prefsAnswered = false;
    const before: string[] = [];
    backend.fetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (!prefsAnswered) before.push(path);
      if (path === "/prefs") await new Promise((r) => setTimeout(r, 5));
      const res = await fetch(path, init);
      if (path === "/prefs") prefsAnswered = true;
      return res;
    });
    await new PlatformPrefs(backend).load();
    expect(before.sort()).toEqual(["/prefs", "/prefs/defaults?key=dashboard", "/prefs/defaults?key=sidebar", "/prefs/defaults?key=theme"]);
  });

  it("writes only the keys that changed, with their revision", async () => {
    const { backend, puts } = fakePlatform({ theme: "dark", sidebar: { pinned: [] } });
    const prefs = new PlatformPrefs(backend);
    const p = await prefs.load();
    await prefs.save({ ...p, pinned: ["a/b"] });
    expect(puts.map((x) => x.key)).toEqual(["sidebar"]);
    expect(puts.find((x) => x.key === "sidebar")!.body).toEqual({ value: { pinned: ["a/b"] }, revision: 1 });
    puts.length = 0;
    await prefs.save({ ...p, pinned: ["a/b"] });
    expect(puts).toEqual([]);
  });

  it("writes over a newer revision from another session", async () => {
    const { backend, rows, puts } = fakePlatform({ theme: "dark" });
    const prefs = new PlatformPrefs(backend);
    const p = await prefs.load();
    rows.set("theme", { key: "theme", value: "light", revision: 5 });
    await prefs.save({ ...p, theme: "system" });
    expect(rows.get("theme")).toEqual({ key: "theme", value: "system", revision: 6 });
    expect(puts.filter((x) => x.key === "theme").map((x) => x.body.revision)).toEqual([1, 5]);
  });
});

const entry = (appId: string, action = "deal.approve"): ShellAuditEntry => ({ appId, action, at: "2026-01-01T00:00:00Z" });

describe("sendAudit", () => {
  it("posts each entry for its app, drops refused ones and returns those to send again", async () => {
    const seen: string[] = [];
    const statuses: Record<string, number> = { "a.web": 201, "b.web": 403, "c.web": 503 };
    const result = await sendAudit(
      (appId) => ({
        fetch: async (path, init) => {
          seen.push(appId + " " + path + " " + (init?.body as string));
          return new Response(null, { status: statuses[appId] });
        },
      }),
      [entry("a.web"), entry("b.web"), entry("c.web")],
    );
    expect(seen[0]).toBe('a.web /audit {"action":"deal.approve"}');
    expect(result.map((e) => e.appId)).toEqual(["c.web"]);
  });
});

describe("AuditSink", () => {
  it("keeps what could not be sent for the next flush", async () => {
    const send = vi.fn().mockResolvedValueOnce([entry("c.web")]).mockResolvedValueOnce([]);
    const sink = new AuditSink(send, 60_000);
    sink.add(entry("a.web"));
    sink.add(entry("c.web"));
    await sink.flush();
    await sink.flush();
    expect(send.mock.calls[1]![0].map((e: ShellAuditEntry) => e.appId)).toEqual(["c.web"]);
    sink.dispose();
  });
});
