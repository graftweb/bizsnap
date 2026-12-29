import type { ShellEvent } from "./types";

const TYPES = ["catalog.changed", "permissions.changed", "notification", "prefs.changed", "session.ended"] as const;

/** What eventStream needs of EventSource; a test passes a stand-in. */
export interface EventSourceLike {
  readonly readyState: number;
  addEventListener(type: string, fn: (e: MessageEvent<string>) => void): void;
  onerror: ((e: Event) => void) | null;
  onopen: ((e: Event) => void) | null;
  close(): void;
}

export interface EventStreamOptions {
  open?: (url: string) => EventSourceLike;
  /** Delay before reopening a stream the browser gave up on (an error status, the server gone): doubles up to max. */
  retryMs?: number;
  maxRetryMs?: number;
}

const CLOSED = 2;

/**
 * GET /api/events as ShellEvents. EventSource reconnects by itself after the server ends the stream, with
 * Last-Event-ID, so missed events are replayed; when it gives up (an error status), the stream is opened again
 * after a delay and "resync" tells the Shell to read again what it may have missed. "connection" tells whether the
 * stream is up: it goes down for a moment each time the server ends a stream, so the Shell waits before it shows it.
 */
export function eventStream(url: string, on: (e: ShellEvent) => void, o: EventStreamOptions = {}): () => void {
  const open = o.open ?? ((u: string) => new EventSource(u, { withCredentials: true }) as unknown as EventSourceLike);
  const first = o.retryMs ?? 2000;
  const max = o.maxRetryMs ?? 60_000;
  let delay = first;
  let es: EventSourceLike | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let lost = false;

  const connect = () => {
    es = open(url);
    for (const type of TYPES) {
      es.addEventListener(type, (m) => {
        let data: unknown;
        try {
          data = JSON.parse(m.data);
        } catch {
          return;
        }
        if (data && typeof data === "object") on({ type, data } as ShellEvent);
      });
    }
    es.onopen = () => {
      delay = first;
      on({ type: "connection", data: { connected: true } });
      if (lost) {
        lost = false;
        on({ type: "resync", data: {} });
      }
    };
    es.onerror = () => {
      if (stopped || !es) return;
      on({ type: "connection", data: { connected: false } });
      if (es.readyState !== CLOSED) return;
      es.close();
      lost = true;
      timer = setTimeout(connect, delay);
      delay = Math.min(max, delay * 2);
    };
  };
  connect();
  return () => {
    stopped = true;
    clearTimeout(timer);
    es?.close();
  };
}
