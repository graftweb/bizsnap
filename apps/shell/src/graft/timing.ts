/*
 * Where the time of the apps' backend calls went, as Rootstock's gateway says in Server-Timing: rs-gateway (the whole
 * time at the gateway), rs-app (the app's worker, to its response headers), rs-sql, rs-kv, rs-blob and rs-queue (the
 * app's calls of that kind: dur their round trips added up, desc how many). The Shell keeps the last ones of each
 * backend in memory, for the diagnostics page.
 */

export interface TimingEntry {
  name: string;
  dur?: number;
  desc?: string;
}

/** The entries of a Server-Timing header, in order; malformed ones are left out. */
export function parseServerTiming(header: string | null | undefined): TimingEntry[] {
  if (!header) return [];
  const out: TimingEntry[] = [];
  for (const part of header.split(",")) {
    const [name, ...params] = part.split(";").map((s) => s.trim());
    if (!name || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)) continue;
    const e: TimingEntry = { name };
    for (const p of params) {
      const eq = p.indexOf("=");
      if (eq < 0) continue;
      const key = p.slice(0, eq).trim().toLowerCase();
      let value = p.slice(eq + 1).trim();
      if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) value = value.slice(1, -1);
      if (key === "dur" && e.dur === undefined && Number.isFinite(Number(value))) e.dur = Number(value);
      else if (key === "desc" && e.desc === undefined) e.desc = value;
    }
    out.push(e);
  }
  return out;
}

export interface BackendTiming {
  at: number;
  /** The app that called. */
  caller: string;
  /** The backend called. */
  target: string;
  method: string;
  /** The path, without the query. */
  path: string;
  status: number;
  entries: TimingEntry[];
}

/** The platform's entries of a call (rs-*), by name, with the platform's own share (rs-gateway − rs-app). */
export function platformTiming(entries: TimingEntry[]): { gateway?: number; app?: number; platform?: number; calls: Record<string, { dur: number; count: number }> } {
  const by = new Map<string, TimingEntry>();
  // The platform's entries come after the app's own; the last of each name is the platform's.
  for (const e of entries) if (e.name.startsWith("rs-")) by.set(e.name, e);
  const gateway = by.get("rs-gateway")?.dur;
  const app = by.get("rs-app")?.dur;
  const calls: Record<string, { dur: number; count: number }> = {};
  for (const [name, e] of by) {
    if (name === "rs-gateway" || name === "rs-app") continue;
    calls[name.slice(3)] = { dur: e.dur ?? 0, count: Number(e.desc) || 0 };
  }
  return { ...(gateway !== undefined ? { gateway } : {}), ...(app !== undefined ? { app } : {}), ...(gateway !== undefined && app !== undefined ? { platform: Math.max(0, gateway - app) } : {}), calls };
}

/** The last calls of each backend made from this browser that carried the platform's entries. */
export class TimingStore {
  #byTarget = new Map<string, BackendTiming[]>();
  #listeners = new Set<() => void>();
  #version = 0;

  constructor(private readonly keep = 50) {}

  add(t: BackendTiming): void {
    if (!t.entries.some((e) => e.name.startsWith("rs-"))) return;
    const list = this.#byTarget.get(t.target) ?? [];
    list.push(t);
    if (list.length > this.keep) list.splice(0, list.length - this.keep);
    this.#byTarget.set(t.target, list);
    this.#version++;
    for (const fn of this.#listeners) fn();
  }
  /** A backend's calls, newest first. */
  of(target: string): BackendTiming[] {
    return [...(this.#byTarget.get(target) ?? [])].reverse();
  }
  version = (): number => this.#version;
  subscribe = (fn: () => void): (() => void) => {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  };
}
