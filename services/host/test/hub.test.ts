import { describe, expect, it } from "vitest";
import { HubCore, MAX_CONNECTION_MS, MAX_PER_USER } from "../src/hub/core.js";

async function readAll(stream: ReadableStream<Uint8Array>, until: (text: string) => boolean): Promise<string> {
  const reader = stream.getReader();
  const dec = new TextDecoder();
  let text = "";
  while (!until(text)) {
    const { done, value } = await reader.read();
    if (done) break;
    text += dec.decode(value);
  }
  reader.releaseLock();
  return text;
}

describe("hub", () => {
  it("delivers to the right sessions and replays after a reconnect", async () => {
    let now = 1000;
    const hub = new HubCore(() => now);
    const a = hub.connect("alice", "s1");
    const b = hub.connect("bob", "s2");
    hub.publish([{ to: { users: ["alice"] }, event: "notification", data: { id: "n1" } }, { to: { all: true }, event: "catalog.changed", data: { revision: 3 } }]);
    const ta = await readAll(a, (t) => t.includes("catalog.changed"));
    expect(ta).toContain('event: notification\ndata: {"id":"n1"}');
    const tb = await readAll(b, (t) => t.includes("catalog.changed"));
    expect(tb).not.toContain("notification");

    // A reconnect of the same session closes the old stream and replays what came after Last-Event-ID.
    const again = hub.connect("alice", "s1", "1");
    expect(await readAll(again, (t) => t.includes("catalog.changed"))).toContain("id: 2\nevent: catalog.changed");
    expect(hub.size).toBe(2);

    now += MAX_CONNECTION_MS;
    hub.tick();
    expect(hub.size).toBe(0);
  });

  it("keeps a few streams per user", () => {
    let now = 0;
    const hub = new HubCore(() => now++);
    for (let i = 0; i < MAX_PER_USER + 3; i++) hub.connect("alice", "s" + i);
    hub.connect("bob", "b1");
    expect(hub.size).toBe(MAX_PER_USER + 1);
  });

  it("disconnects users", () => {
    const hub = new HubCore();
    hub.connect("alice", "s1");
    hub.connect("alice", "s2");
    hub.connect("bob", "s3");
    hub.disconnect({ users: ["alice"] });
    expect(hub.size).toBe(1);
  });
});
