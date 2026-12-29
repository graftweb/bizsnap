import { describe, expect, it } from "vitest";
import { parseServerTiming, platformTiming, TimingStore } from "../src/graft/timing";

describe("Server-Timing", () => {
  it("parses entries, quoted descriptions and all", () => {
    expect(parseServerTiming('app;dur=12.5, rs-sql;dur=3;desc="2", cache;desc=hit, bad name;dur=1, ;dur=2, rs-gateway;dur=x')).toEqual([
      { name: "app", dur: 12.5 },
      { name: "rs-sql", dur: 3, desc: "2" },
      { name: "cache", desc: "hit" },
      { name: "rs-gateway" },
    ]);
    expect(parseServerTiming(null)).toEqual([]);
  });

  it("splits the platform's time from the app's, and counts the calls", () => {
    const e = parseServerTiming("rs-app;dur=1, rs-app;dur=40, rs-sql;dur=25;desc=3, rs-kv;dur=2;desc=1, rs-gateway;dur=52");
    expect(platformTiming(e)).toEqual({ gateway: 52, app: 40, platform: 12, calls: { sql: { dur: 25, count: 3 }, kv: { dur: 2, count: 1 } } });
    expect(platformTiming(parseServerTiming("db;dur=3"))).toEqual({ calls: {} });
  });

  it("keeps the last calls of each backend that carry the platform's entries", () => {
    const s = new TimingStore(2);
    let changes = 0;
    s.subscribe(() => changes++);
    const t = (n: number, header = "rs-gateway;dur=" + n) => ({ at: n, caller: "a.web", target: "a.web", method: "GET", path: "/" + n, status: 200, entries: parseServerTiming(header) });
    s.add(t(1));
    s.add(t(2, "db;dur=2"));
    s.add(t(3));
    s.add(t(4));
    expect(s.of("a.web").map((x) => x.path)).toEqual(["/4", "/3"]);
    expect(changes).toBe(3);
    expect(s.of("b.web")).toEqual([]);
  });
});
