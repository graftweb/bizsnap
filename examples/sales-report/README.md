# Sales report (example)

A package that depends on another one: `acme.sales-report` requires `acme.crm` (`bizsnap.json` `requires.packages`) and reads its deals with the scope the CRM exports (`app:acme.crm.web:crm.read`), and the company-wide totals straight from the CRM's database, read-only (Rootstock 0.6 `readFrom`). It is the end-to-end fixture for dependencies between packages, exported scopes, the permissions an administrator must confirm, and the Shell's rule for calls between apps.

```sh
npm test         # the backend's unit tests
npm run build    # apps/acme.sales-report.web.graft and backends/acme.sales-report.web.rootstock
npx bizsnap pack # acme.sales-report-0.1.0.bizsnap
```

| Where | What |
|---|---|
| `bizsnap.json` `requires.packages` | `acme.crm ^0.1.0`: the Host refuses to install without it, and the Shell lets this package's apps reach the CRM's (not the other way round) |
| `bizsnap.json` `delegated`, `server/rootstock.json` `delegate` | `app:acme.crm.web:crm.read`: exported by the CRM, so it can be granted at install and pre-trusted; a scope the CRM does not export would need an administrator |
| `server/src/worker.ts` | `/summary` reads the CRM's `/deals` for the user. `fromRootstock` turns the gateway's `E_FORBIDDEN` into a permission request (the Shell asks the user); `E_SCOPE_NOT_GRANTED` (not in the grant) is answered as an error, never asked for |
| `server/rootstock.json` `resources.CRM`, `server/src/worker.ts` `/company` | the company-wide totals, read-only from the view the CRM's database exports (`api_deal_stats`, `readFrom`). Another package's database: an administrator approves `infra:sql:acme.crm.web/DB#r` at install, since it gives all of that database. Only for `report.company` (role `sales-report.manager`); without the grant `env.CRM` is absent and the page leaves the section out |
| `src/routes/report.tsx` | the report page; a customer opens in the CRM with `Nav.open({ app: "acme.crm.web", route: "/customers/<id>" })` |
| `src/routes/widget-win-rate.tsx` | the dashboard widget |
| [`../test`](../test) | the install plan and the Shell's call rule for both example packages, with the Host's and the Shell's own code |

With `npm run dev` alone the CRM is not there: `rootstock dev` runs only this app, so the page shows the CRM as unavailable.
