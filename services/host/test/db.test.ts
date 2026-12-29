import { describe, expect, it } from "vitest";
import { first, isTransient, reads, run } from "../src/db.js";
import { createHarness } from "./harness.js";

/** A D1 whose calls fail with `error` the first `failures` times, then answer `rows`. */
function flaky(error: string, failures: number, rows: unknown[] = [{ n: 1 }]) {
  let calls = 0;
  const attempt = async <T>(value: T) => {
    calls++;
    if (calls <= failures) throw new Error(error);
    return value;
  };
  const statement = { bind: () => statement, first: () => attempt(rows[0]), all: () => attempt({ results: rows }), run: () => attempt({ meta: { changes: 1 } }) };
  const db = { prepare: () => statement, batch: (list: unknown[]) => attempt(list.map(() => ({ results: rows }))) } as unknown as D1Database;
  return { db, calls: () => calls };
}

describe("D1 errors", () => {
  it("tries a read once more after a transient error", async () => {
    const f = flaky("D1_ERROR: Network connection lost.", 1);
    expect(await first(f.db, "SELECT 1")).toEqual({ n: 1 });
    expect(f.calls()).toBe(2);
    const b = flaky("D1_ERROR: Durable Object reset because its code was updated.", 1);
    expect(await reads(b.db, [b.db.prepare("SELECT 1")])).toEqual([[{ n: 1 }]]);
  });

  it("does not retry other errors, nor writes", async () => {
    const f = flaky("D1_ERROR: no such table: x", 1);
    await expect(first(f.db, "SELECT 1")).rejects.toThrow(/no such table/);
    expect(f.calls()).toBe(1);
    const w = flaky("D1_ERROR: Network connection lost.", 1);
    await expect(run(w.db, "UPDATE x SET y = 1")).rejects.toThrow(/connection lost/);
    expect(w.calls()).toBe(1);
    expect(isTransient(new Error("UNIQUE constraint failed"))).toBe(false);
  });

  it("answers 503 with Retry-After when D1 keeps failing", async () => {
    const h = createHarness();
    const f = flaky("D1_ERROR: Network connection lost.", 100);
    const r = await h.app.fetch(new Request("http://localhost/api/auth/session", { headers: { "x-bizsnap-tenant": "acme" } }), { ...h.env, DB: f.db });
    expect(r.status).toBe(503);
    expect(r.headers.get("retry-after")).toBe("1");
    expect(((await r.json()) as { error: { code: string; requestId: string } }).error).toMatchObject({ code: "E_UNAVAILABLE", requestId: expect.any(String) });
  });
});
