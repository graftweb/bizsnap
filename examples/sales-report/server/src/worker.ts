// The report's backend. It keeps no data: it reads the CRM's deals for the user, with the scope the CRM exports
// (app:acme.crm.web:crm.read; bizsnap.json requires acme.crm and names the permission in "delegated").
import { defineWorker, router } from "@graftweb/rootstock";
import { fromRootstock, needDelegation, requiredPermissions } from "@bizsnap/server-sdk";
import type { Env } from "../rootstock-env";

const CRM = "acme.crm.web";

interface Deal {
  amount: number;
  stage: "lead" | "qualified" | "proposal" | "won" | "lost";
  customer_id: number;
  customer: string;
  owner_id: string;
  owner_name: string;
}

interface Row {
  key: string;
  name: string;
  won: number;
  lost: number;
  open: number;
  wonAmount: number;
}

function summarize(deals: Deal[], keyOf: (d: Deal) => [string, string]): Row[] {
  const rows = new Map<string, Row>();
  for (const d of deals) {
    const [key, name] = keyOf(d);
    const r = rows.get(key) ?? { key, name, won: 0, lost: 0, open: 0, wonAmount: 0 };
    if (d.stage === "won") (r.won++, (r.wonAmount += d.amount));
    else if (d.stage === "lost") r.lost++;
    else r.open++;
    rows.set(key, r);
  }
  return [...rows.values()].sort((a, b) => b.wonAmount - a.wonAmount);
}

const winRate = (won: number, lost: number) => (won + lost ? won / (won + lost) : null);

const api = router<Env>().get("/summary", { scope: "report.read", user: true }, async (_request, env) => {
  // For the same user: the gateway gives the CRM only what the user may do there and this app's grant allows.
  const res = await fromRootstock(CRM, await env.RS.app(CRM).fetch("https://crm/deals"));
  // A permission the user has not allowed yet goes back as it is: the Shell asks and retries. Any other refusal
  // (E_SCOPE_NOT_GRANTED: the administrator did not give this app the CRM's scope) is not something to ask for.
  if (res.status === 403 && requiredPermissions(await res.clone().json().catch(() => undefined))) return res;
  if (!res.ok) {
    const code = ((await res.json().catch(() => ({}))) as { error?: { code?: string } }).error?.code ?? "E_" + res.status;
    // Before the user allows it (and without the administrator trusting it for everyone) the gateway gives this app
    // no CRM scope at all and answers E_FORBIDDEN itself, without naming one: ask for the one the report needs.
    if (res.status === 403 && code === "E_FORBIDDEN") return needDelegation([`app:${CRM}:crm.read`]);
    console.error("the CRM refused:", code);
    return Response.json({ error: { code: "CRM_UNAVAILABLE", message: "the CRM answered " + res.status + " " + code } }, { status: 502 });
  }
  const { deals } = (await res.json()) as { deals: Deal[] };
  const won = deals.filter((d) => d.stage === "won");
  const lost = deals.filter((d) => d.stage === "lost").length;
  return Response.json({
    total: { won: won.length, lost, open: deals.length - won.length - lost, wonAmount: won.reduce((n, d) => n + d.amount, 0), winRate: winRate(won.length, lost) },
    byCustomer: summarize(deals, (d) => [String(d.customer_id), d.customer]),
    byOwner: summarize(deals, (d) => [d.owner_id, d.owner_name]),
  });
});

export default defineWorker<Env>({
  fetch: api.fetch,
});
