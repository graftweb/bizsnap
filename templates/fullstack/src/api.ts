import { useMemo } from "react";
import { useGraft } from "@graftweb/react/app";
import { backend } from "@graftweb/rootstock-graft/app";

export interface Item {
  sku: string;
  name: string;
  on_hand: number;
  min_level: number;
}

export interface Movement {
  delta: number;
  reason: string;
  user_id: string;
  at: string;
}

/** An error the backend answered with: its code (STOCK_SHORT, E_NOT_FOUND …) and message. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * The app's backend, through the Shell (rootstock.fetch): the app holds no credential, and the Shell vouches for
 * it. When the backend needs a permission the user has not allowed yet, the Shell asks the user and retries, so
 * calls that may ask wait without a timeout.
 */
export function useApi() {
  const app = useGraft();
  return useMemo(() => {
    const quick = backend(app);
    const patient = backend(app, { timeoutMs: 0 });
    const call = async <T>(path: string, init?: RequestInit & { mayAsk?: boolean }): Promise<T> => {
      const res = await (init?.mayAsk ? patient : quick).fetch(path, {
        ...init,
        ...(init?.body ? { headers: { "content-type": "application/json" } } : {}),
      });
      if (!res.ok) {
        const e = ((await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } }).error;
        throw new ApiError(res.status, e?.code ?? "E_" + res.status, e?.message ?? res.statusText);
      }
      return (res.status === 204 ? undefined : await res.json()) as T;
    };
    return {
      items: (q?: string) => call<{ items: Item[] }>("/items" + (q ? "?q=" + encodeURIComponent(q) : "")).then((r) => r.items),
      item: (sku: string) => call<{ item: Item; movements: Movement[] }>("/items/" + encodeURIComponent(sku)),
      adjust: (sku: string, delta: number, reason: string) => call<{ item: Item }>("/items/" + encodeURIComponent(sku) + "/adjust", { method: "POST", body: JSON.stringify({ delta, reason }) }).then((r) => r.item),
      requestRestock: (sku: string) => call<void>("/items/" + encodeURIComponent(sku) + "/restock-request", { method: "POST", body: "{}", mayAsk: true }),
    };
  }, [app]);
}
