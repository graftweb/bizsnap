import type { RootstockPlatform } from "@graftweb/rootstock-protocol";
import { throwIfPermissionRequired } from "./permissions.js";

/** The part of a worker's env this package needs. */
export interface WithRS {
  RS: RootstockPlatform;
}

/** A call the platform app or the host answered with an error. */
export class BizSnapError extends Error {
  override readonly name = "BizSnapError";
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly detail?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export async function call<T>(fetcher: { fetch(input: string, init?: RequestInit): Promise<Response> }, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetcher.fetch(path, init);
  await throwIfPermissionRequired(res);
  if (!res.ok) {
    let e: { code?: string; message?: string; detail?: Record<string, unknown> } = {};
    try {
      e = ((await res.json()) as { error?: typeof e }).error ?? {};
    } catch {
      // not JSON
    }
    throw new BizSnapError(e.code ?? "E_HTTP_" + res.status, e.message ?? `${path}: HTTP ${res.status}`, res.status, e.detail);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const jsonInit = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
