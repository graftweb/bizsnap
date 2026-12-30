# CRM (example)

A whole BizSnap App package, `acme.crm`, used as the end-to-end fixture of the platform: one app, `acme.crm.web`, with pages, a dashboard widget, shortcuts and a Rootstock backend. It is built like the [fullstack template](../../templates/fullstack), with more of the platform in use.

```sh
npm run dev      # rootstock dev and Vite: open /__graft/dev/crm (the widget: /__graft/dev/crm/widgets/pipeline)
npm test         # the backend's unit tests
npm run build    # apps/acme.crm.web.graft and backends/acme.crm.web.rootstock
npx bizsnap pack # acme.crm-0.1.0.bizsnap
```

What it shows:

| Where | What |
|---|---|
| `bizsnap.json` `routes` | bound to `/crm`: the app's `/deals/3` is the Shell's `/crm/deals/3`, the path its notifications link to |
| `bizsnap.json` `widgets` | the pipeline widget, the app's route `/widgets/pipeline` mounted on a dashboard; listed only for users with `crm.read` |
| `bizsnap.json` `shortcuts` | deals, customers, and "new deal" as a quick action, for the Apps screen and the sidebar |
| `bizsnap.json` `delegated` | what the backend does for users, with the reasons people are shown: notifications, audit, the Host's directory |
| `bizsnap.json` `exports` | `crm.read`, which apps of other packages may be given (to read deals) |
| `server/rootstock.json` `DB.exports`, `server/migrations/0003_api_views.sql` | `api_deal_stats`, company-wide totals by stage and month that other apps may read from this database (the sales report's `readFrom`) |
| `src/routes/root.tsx` | the app's own navigation between its sections; the Shell draws the rest |
| `src/routes/deals.tsx` | a list with search and a stage filter in the URL (the widget links to `/crm?stage=…`) |
| `src/routes/deal.tsx` | moving a deal with the revision it was read at: a move by someone else meanwhile answers `STALE` |
| `src/routes/deal-new.tsx` | an owner picker on the Host's directory: the first search may make the Shell ask the user (`host:users.read`) |
| `src/routes/customer.tsx` | `/customers/<id>`, the page other apps open with `Nav.open({ path: "/crm/customers/<id>" })` |
| `src/routes/widget-pipeline.tsx` | the widget: its body only, a badge on the Shell's frame (`Widget.setBadge`), links through `Nav.open`, refreshed at most every minute |
| `server/src/worker.ts` | scopes per route; notifications to a deal's owner and audit records after changes (`@bizsnap/server-sdk`); `directory(env).search` |

`rootstock dev` runs only this app: calls to the platform app and to the Host's directory fail there and are logged (the people search finds nobody).
