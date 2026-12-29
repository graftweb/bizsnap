import { useMemo } from "react";
import { useGraft } from "@graftweb/react/app";
import { backend } from "@graftweb/rootstock-graft/app";

export const STAGES = ["lead", "qualified", "proposal", "won", "lost"] as const;
export type Stage = (typeof STAGES)[number];

export interface Customer {
  id: number;
  name: string;
  city: string | null;
  deals?: number;
  open_amount?: number;
}

export interface Deal {
  id: number;
  title: string;
  amount: number;
  stage: Stage;
  owner_id: string;
  owner_name: string;
  revision: number;
  updated_at: string;
  customer_id: number;
  customer: string;
}

export interface Person {
  id: string;
  name: string;
  email?: string;
}

/** An error the backend answered with: its code (STALE, E_NOT_FOUND …) and message. */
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
 * The CRM's backend, through the Shell (rootstock.fetch). A call that may need the user's permission (the people
 * search: the Host's directory) waits without a timeout, while the Shell asks the user.
 */
export function useApi() {
  const app = useGraft();
  return useMemo(() => {
    const quick = backend(app);
    const patient = backend(app, { timeoutMs: 0 });
    const call = async <T>(path: string, init?: RequestInit & { mayAsk?: boolean }): Promise<T> => {
      const res = await (init?.mayAsk ? patient : quick).fetch(path, { ...init, ...(init?.body ? { headers: { "content-type": "application/json" } } : {}) });
      if (!res.ok) {
        const e = ((await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } }).error;
        throw new ApiError(res.status, e?.code ?? "E_" + res.status, e?.message ?? res.statusText);
      }
      return (await res.json()) as T;
    };
    const post = <T>(path: string, body: unknown) => call<T>(path, { method: "POST", body: JSON.stringify(body) });
    const query = (p: Record<string, string | undefined>) => {
      const s = new URLSearchParams(Object.entries(p).filter((e): e is [string, string] => !!e[1])).toString();
      return s ? "?" + s : "";
    };
    return {
      customers: (q?: string) => call<{ customers: Customer[] }>("/customers" + query({ q })).then((r) => r.customers),
      customer: (id: string) => call<{ customer: Customer; deals: Deal[] }>("/customers/" + encodeURIComponent(id)),
      addCustomer: (c: { name: string; city?: string }) => post<{ id: number }>("/customers", c),
      deals: (p: { stage?: string; q?: string }) => call<{ deals: Deal[] }>("/deals" + query(p)).then((r) => r.deals),
      deal: (id: string) => call<{ deal: Deal }>("/deals/" + encodeURIComponent(id)).then((r) => r.deal),
      addDeal: (d: { customerId: number; title: string; amount: number; owner?: Person }) => post<{ id: number }>("/deals", d),
      move: (id: number, stage: Stage, revision: number) => post<{ revision: number }>("/deals/" + id + "/stage", { stage, revision }),
      pipeline: () => call<{ stages: { stage: Stage; deals: number; amount: number }[] }>("/pipeline").then((r) => r.stages),
      people: (q: string) => call<{ people: Person[] }>("/people" + query({ q }), { mayAsk: true }).then((r) => r.people),
    };
  }, [app]);
}
