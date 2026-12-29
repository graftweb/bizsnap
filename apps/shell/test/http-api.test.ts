import { afterEach, describe, expect, it, vi } from "vitest";
import { httpApi } from "../src/api/http";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const SESSION = { user: { id: "u1", login: "a", name: "A" }, tenant: { id: "t", name: "T" }, admin: false, mustChangePassword: false };

function stub(signedIn: boolean) {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push((init.method ?? "GET") + " " + url);
      if (!signedIn) return json(401, { error: { code: "E_UNAUTHENTICATED", message: "no session" } });
      if (url === "/api/auth/session") return json(200, SESSION);
      if (url === "/api/catalog") return json(200, { revision: 1, packages: [] });
      if (url === "/api/rootstock-token") return json(200, { access_token: "t", expires_in: 300, gateway: "https://gw.example" });
      return json(404, {});
    }),
  );
  return { store, calls };
}

afterEach(() => vi.unstubAllGlobals());

describe("httpApi at start", () => {
  it("asks for the catalog and the platform token with the session when the browser was signed in", async () => {
    const { store, calls } = stub(true);
    store.set("bizsnap.signedIn", "1");
    const api = httpApi();
    await api.session();
    expect(calls).toEqual(["GET /api/catalog", "POST /api/rootstock-token", "GET /api/auth/session"]);
    await api.catalog();
    await api.catalog();
    expect(calls.filter((c) => c === "GET /api/catalog")).toHaveLength(2);
  });

  it("asks for the session alone otherwise, and forgets the hint when there is none", async () => {
    const first = stub(true);
    await httpApi().session();
    expect(first.calls).toEqual(["GET /api/auth/session"]);
    expect(first.store.get("bizsnap.signedIn")).toBe("1");

    const { store, calls } = stub(false);
    store.set("bizsnap.signedIn", "1");
    const api = httpApi();
    expect(await api.session()).toBeNull();
    expect(store.has("bizsnap.signedIn")).toBe(false);
    calls.length = 0;
    await api.catalog().catch(() => {});
    expect(calls).toEqual(["GET /api/catalog"]);
  });
});
