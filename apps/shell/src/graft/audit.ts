import type { AuditEntry } from "@bizsnap/sdk";
import type { ShellAuditEntry } from "../api/types";

const ACTION = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;
const MAX_DATA = 8 * 1024;

/** An app's audit entry, checked; throws TypeError when it is not one. */
export function checkAuditEntry(entry: unknown): AuditEntry {
  if (!entry || typeof entry !== "object") throw new TypeError("an audit entry is { action, target?, data? }");
  const { action, target, data } = entry as Record<string, unknown>;
  if (typeof action !== "string" || action.length > 128 || !ACTION.test(action)) throw new TypeError('action must look like "deal.approve"');
  const out: AuditEntry = { action };
  if (target !== undefined) {
    const t = target as Record<string, unknown>;
    if (!t || typeof t !== "object" || typeof t.type !== "string" || typeof t.id !== "string" || t.type.length > 64 || t.id.length > 256) {
      throw new TypeError("target must be { type, id, label? }");
    }
    out.target = { type: t.type, id: t.id };
    if (typeof t.label === "string") out.target.label = t.label.slice(0, 256);
  }
  if (data !== undefined) {
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new TypeError("data must be an object");
    const json = JSON.stringify(data);
    if (new TextEncoder().encode(json).byteLength > MAX_DATA) throw new TypeError("data is over 8 KiB");
    out.data = JSON.parse(json) as Record<string, unknown>;
  }
  return out;
}

/** Collects audit entries and sends them in batches; send returns the entries to try again. */
export class AuditSink {
  #pending: ShellAuditEntry[] = [];
  #timer: ReturnType<typeof setTimeout> | undefined;
  constructor(
    private readonly send: (entries: ShellAuditEntry[]) => Promise<ShellAuditEntry[] | void>,
    private readonly delayMs = 2000,
    private readonly max = 50,
  ) {}

  add(entry: ShellAuditEntry): void {
    this.#pending.push(entry);
    if (this.#pending.length >= this.max) void this.flush();
    else this.#timer ??= setTimeout(() => void this.flush(), this.delayMs);
  }

  /** Stops retrying (the session ended). */
  dispose(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#pending = [];
  }

  async flush(): Promise<void> {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    const batch = this.#pending.splice(0);
    if (batch.length === 0) return;
    let again: ShellAuditEntry[];
    try {
      again = (await this.send(batch)) ?? [];
    } catch {
      again = batch;
    }
    // Kept for the next flush, up to a bound, so that a backend outage does not lose them nor grow without end.
    if (again.length > 0) {
      this.#pending.unshift(...again.slice(-500));
      this.#timer ??= setTimeout(() => void this.flush(), this.delayMs * 15);
    }
  }
}
