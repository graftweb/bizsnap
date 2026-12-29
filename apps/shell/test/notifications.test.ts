import { describe, expect, it, vi } from "vitest";
import type { InboxItem } from "../src/api/types";
import { NotificationStore, type InboxSource } from "../src/shell/notifications";

const item = (id: string, createdAt: string, read = false): InboxItem => ({ id, title: id, appId: "a.web", createdAt, level: "info", read });

function source(items: InboxItem[], unread: number, cursor?: string): InboxSource & { markRead: ReturnType<typeof vi.fn>; deleteNotification: ReturnType<typeof vi.fn> } {
  return {
    inbox: vi.fn(async (o?: { cursor?: string }) => (o?.cursor ? { items: [item("old", "2026-01-01T00:00:00Z", true)], unread } : { items, unread, ...(cursor ? { cursor } : {}) })),
    markRead: vi.fn(async () => {}),
    deleteNotification: vi.fn(async () => {}),
  };
}

describe("NotificationStore", () => {
  it("loads the inbox and keeps pushed notifications newer than it", async () => {
    const src = source([item("b", "2026-02-02T00:00:00Z"), item("a", "2026-02-01T00:00:00Z", true)], 1, "c1");
    const store = new NotificationStore(src);
    store.add({ id: "n", title: "n", appId: "a.web", createdAt: "2026-02-03T00:00:00Z" });
    await store.load();
    let s = store.snapshot();
    expect(s.items.map((n) => n.id)).toEqual(["n", "b", "a"]);
    expect(s.unread).toBe(2);
    expect(s.more).toBe(true);
    await store.loadMore();
    s = store.snapshot();
    expect(s.items.map((n) => n.id)).toEqual(["n", "b", "a", "old"]);
    expect(s.more).toBe(false);
  });

  it("marks read and deletes at once, and tells the backend", async () => {
    const src = source([item("b", "2026-02-02T00:00:00Z"), item("a", "2026-02-01T00:00:00Z")], 2);
    const store = new NotificationStore(src);
    await store.load();
    expect(store.add({ id: "b", title: "b", appId: "a.web", createdAt: "x" })).toBe(false);
    store.markRead("b");
    expect(store.snapshot().unread).toBe(1);
    expect(src.markRead).toHaveBeenCalledWith(["b"]);
    store.remove("a");
    expect(store.snapshot().unread).toBe(0);
    expect(src.deleteNotification).toHaveBeenCalledWith("a");
    store.markAllRead();
    expect(src.markRead).toHaveBeenCalledTimes(1);
  });

  it("works on with what arrives when the inbox is out of reach", async () => {
    const store = new NotificationStore({ inbox: () => Promise.reject(new Error("down")), markRead: async () => {}, deleteNotification: async () => {} });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await store.load();
    store.add({ id: "n", title: "n", appId: "a.web", createdAt: "2026-02-03T00:00:00Z" });
    expect(store.snapshot()).toMatchObject({ offline: true, unread: 1 });
  });
});
