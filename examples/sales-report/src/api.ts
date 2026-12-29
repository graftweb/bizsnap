import { useMemo } from "react";
import { useGraft } from "@graftweb/react/app";
import { backend } from "@graftweb/rootstock-graft/app";

export interface Row {
  key: string;
  name: string;
  won: number;
  lost: number;
  open: number;
  wonAmount: number;
}

export interface Summary {
  total: { won: number; lost: number; open: number; wonAmount: number; winRate: number | null };
  byCustomer: Row[];
  byOwner: Row[];
}

/**
 * The report's backend, through the Shell. The first call may make the Shell ask the user to let this app read the
 * CRM's deals (app:acme.crm.web:crm.read), so it waits without a timeout.
 */
export function useApi() {
  const app = useGraft();
  return useMemo(() => {
    const api = backend(app, { timeoutMs: 0 });
    return {
      summary: async (): Promise<Summary> => {
        const res = await api.fetch("/summary");
        if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message ?? res.statusText);
        return res.json();
      },
    };
  }, [app]);
}
