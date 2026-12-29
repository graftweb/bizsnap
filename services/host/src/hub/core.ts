/*
 * Live events for a tenant's sessions (Server-Sent Events): one connection per session, events kept for a few
 * minutes so that a client reconnecting with Last-Event-ID gets what it missed. Plain code, run by the Hub
 * Durable Object; tests use it directly.
 */

/** Who an event is for: every session of the tenant, some users, or some sessions. */
export type Audience = { all: true } | { users: string[] } | { sessions: string[] };

export interface HubEvent {
  to: Audience;
  event: string;
  data: unknown;
}

interface Kept {
  id: number;
  at: number;
  to: Audience;
  event: string;
  data: string;
}

interface Connection {
  userId: string;
  session: string;
  write(chunk: string): void;
  close(): void;
  openedAt: number;
}

export const KEEP_MS = 5 * 60_000;
export const MAX_CONNECTION_MS = 10 * 60_000;
export const PING_MS = 25_000;
const MAX_KEPT = 2000;
/** Open streams per user (tabs, devices); a new one beyond closes the oldest. */
export const MAX_PER_USER = 8;

const encoder = new TextEncoder();

function reaches(to: Audience, c: { userId: string; session: string }): boolean {
  if ("all" in to) return true;
  if ("users" in to) return to.users.includes(c.userId);
  return to.sessions.includes(c.session);
}

export class HubCore {
  private next = 1;
  private kept: Kept[] = [];
  private connections = new Map<string, Connection>();

  constructor(private readonly now: () => number = Date.now) {}

  get size(): number {
    return this.connections.size;
  }

  /** Opens the stream of a session; an earlier connection of the same session is closed. */
  connect(userId: string, session: string, lastEventId?: string): ReadableStream<Uint8Array> {
    this.connections.get(session)?.close();
    const mine = [...this.connections.values()].filter((c) => c.userId === userId).sort((a, b) => a.openedAt - b.openedAt);
    for (const c of mine.slice(0, Math.max(0, mine.length - MAX_PER_USER + 1))) c.close();
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const conn: Connection = {
      userId,
      session,
      openedAt: this.now(),
      write: (chunk) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          this.drop(conn);
        }
      },
      close: () => {
        this.drop(conn);
        try {
          controller.close();
        } catch {
          // already closed
        }
      },
    };
    const stream = new ReadableStream<Uint8Array>({
      start: (c) => {
        controller = c;
      },
      cancel: () => this.drop(conn),
    });
    this.connections.set(session, conn);
    conn.write("retry: 3000\n: connected\n\n");
    const after = Number(lastEventId);
    if (Number.isInteger(after) && after > 0) for (const k of this.kept) if (k.id > after && reaches(k.to, conn)) conn.write(frame(k));
    return stream;
  }

  publish(events: HubEvent[]): number {
    let delivered = 0;
    const at = this.now();
    for (const e of events) {
      const k: Kept = { id: this.next++, at, to: e.to, event: e.event, data: JSON.stringify(e.data ?? null) };
      this.kept.push(k);
      for (const c of this.connections.values()) {
        if (reaches(k.to, c)) {
          c.write(frame(k));
          delivered++;
        }
      }
    }
    this.trim();
    return delivered;
  }

  /** Pings every connection, and closes the ones open too long (clients reconnect with Last-Event-ID). */
  tick(): void {
    const now = this.now();
    for (const c of [...this.connections.values()]) {
      if (now - c.openedAt >= MAX_CONNECTION_MS) c.close();
      else c.write(": ping\n\n");
    }
    this.trim();
  }

  /** Closes the connections of some users or sessions (signed out, disabled). */
  disconnect(to: Audience): void {
    for (const c of [...this.connections.values()]) if (reaches(to, c)) c.close();
  }

  private drop(c: Connection): void {
    if (this.connections.get(c.session) === c) this.connections.delete(c.session);
  }

  private trim(): void {
    const oldest = this.now() - KEEP_MS;
    while (this.kept.length && (this.kept[0]!.at < oldest || this.kept.length > MAX_KEPT)) this.kept.shift();
  }
}

function frame(k: Kept): string {
  return `id: ${k.id}\nevent: ${k.event}\ndata: ${k.data}\n\n`;
}
