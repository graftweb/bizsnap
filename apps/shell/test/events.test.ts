import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eventStream, type EventSourceLike } from "../src/api/events";
import type { ShellEvent } from "../src/api/types";

class FakeSource implements EventSourceLike {
  readyState = 0;
  onerror: ((e: Event) => void) | null = null;
  onopen: ((e: Event) => void) | null = null;
  listeners = new Map<string, (e: MessageEvent<string>) => void>();
  closed = false;
  addEventListener(type: string, fn: (e: MessageEvent<string>) => void) {
    this.listeners.set(type, fn);
  }
  close() {
    this.closed = true;
    this.readyState = 2;
  }
  open() {
    this.readyState = 1;
    this.onopen?.(new Event("open"));
  }
  push(type: string, data: string) {
    this.listeners.get(type)?.({ data } as MessageEvent<string>);
  }
  fail() {
    this.readyState = 2;
    this.onerror?.(new Event("error"));
  }
}

describe("eventStream", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("passes the known events on, parsed", () => {
    const sources: FakeSource[] = [];
    const got: ShellEvent[] = [];
    eventStream("/api/events", (e) => got.push(e), { open: () => (sources.push(new FakeSource()), sources.at(-1)!) });
    sources[0]!.open();
    sources[0]!.push("catalog.changed", '{"revision":7}');
    sources[0]!.push("notification", "not json");
    expect(got).toEqual([
      { type: "connection", data: { connected: true } },
      { type: "catalog.changed", data: { revision: 7 } },
    ]);
  });

  it("opens the stream again when the browser gave up, and asks for a resync", () => {
    const sources: FakeSource[] = [];
    const got: ShellEvent[] = [];
    const stop = eventStream("/api/events", (e) => got.push(e), { open: () => (sources.push(new FakeSource()), sources.at(-1)!), retryMs: 1000 });
    sources[0]!.open();
    sources[0]!.fail();
    expect(sources).toHaveLength(1);
    vi.advanceTimersByTime(1000);
    expect(sources).toHaveLength(2);
    sources[1]!.open();
    expect(got).toEqual([
      { type: "connection", data: { connected: true } },
      { type: "connection", data: { connected: false } },
      { type: "connection", data: { connected: true } },
      { type: "resync", data: {} },
    ]);
    stop();
    expect(sources[1]!.closed).toBe(true);
  });

  it("leaves reconnecting to the browser while the stream is not closed", () => {
    const sources: FakeSource[] = [];
    eventStream("/api/events", () => undefined, { open: () => (sources.push(new FakeSource()), sources.at(-1)!) });
    sources[0]!.readyState = 0;
    sources[0]!.onerror?.(new Event("error"));
    vi.advanceTimersByTime(120_000);
    expect(sources).toHaveLength(1);
  });
});
