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

/** Every deal of the company, for those with report.company. */
export type CompanyTotals = Summary["total"];

/** A refusal of the backend, with its error code (CRM_UNAVAILABLE, …) for the page to explain. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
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
        if (!res.ok) {
          const e = ((await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } }).error;
          throw new ApiError(e?.code ?? "E_" + res.status, e?.message ?? res.statusText);
        }
        return res.json();
      },
      /** null when the user may not see them, or the administrator did not let this app read the CRM's database. */
      company: async (): Promise<CompanyTotals | null> => {
        const res = await api.fetch("/company");
        return res.ok ? res.json() : null;
      },
    };
  }, [app]);
}
