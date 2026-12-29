import { describe, expect, it } from "vitest";
import { getObject, listObjects, stamp } from "../deploy/r2.mjs";

describe("backup helpers", () => {
  it("lists every page of a bucket", async () => {
    const urls: string[] = [];
    const pages = [
      { success: true, result: [{ key: "t/a/packages/x/1.0.0.bizsnap", size: 3, etag: "e1", last_modified: "2026-12-29T00:00:00Z" }], result_info: { is_truncated: true, cursor: "c1" } },
      { success: true, result: [{ key: "t/b/files/y/1/assets/i.svg", size: 5, etag: "e2", last_modified: "2026-12-29T00:00:01Z" }], result_info: { is_truncated: false } },
    ];
    const fake = async (url: string, init: { headers: Record<string, string> }) => {
      urls.push(url);
      expect(init.headers.authorization).toBe("Bearer tok");
      return Response.json(pages[urls.length - 1]);
    };
    const items = await listObjects({ accountId: "acc", token: "tok", bucket: "pk", fetch: fake as never });
    expect(items.map((o) => o.key)).toEqual(["t/a/packages/x/1.0.0.bizsnap", "t/b/files/y/1/assets/i.svg"]);
    expect(urls[0]).toBe("https://api.cloudflare.com/client/v4/accounts/acc/r2/buckets/pk/objects?per_page=1000");
    expect(urls[1]).toContain("cursor=c1");
  });

  it("fails loudly, and encodes keys segment by segment", async () => {
    await expect(listObjects({ accountId: "acc", token: "t", bucket: "pk", fetch: (async () => Response.json({ success: false, errors: [{ message: "denied" }] }, { status: 403 })) as never })).rejects.toThrow(/HTTP 403.*denied/);
    let url = "";
    const data = await getObject({ accountId: "acc", token: "t", bucket: "pk", key: "t/a/files/x/1/assets/a b#.svg", fetch: (async (u: string) => ((url = u), new Response("abc"))) as never });
    expect(new TextDecoder().decode(data)).toBe("abc");
    expect(url.endsWith("/objects/t/a/files/x/1/assets/a%20b%23.svg")).toBe(true);
  });

  it("names a backup after its time", () => {
    expect(stamp(new Date("2026-12-29T13:05:07.123Z"))).toBe("2026-12-29T13-05-07Z");
  });
});
