# Stock service (template: backend)

A BizSnap App package with a [Rootstock](https://github.com/graftweb/rootstock) backend and no front end: a service that users reach through other apps, and that other packages call with the scopes it exports. It keeps items and their stock, corrects stock, reserves it for orders, and tells an item's owner when it runs low.

```sh
npm install
npm run dev      # rootstock dev: the backend on a local Rootstock, redeployed on every change
npm test         # the worker's unit tests, in Node.js with in-memory bindings
npm run build    # type-check, then backends/example.stock.api.rootstock
npx bizsnap pack # check and write example.stock-0.1.0.bizsnap, for the administrator to install
```

With `npm run dev` running, `curl localhost:8788/apps/example.stock.api/items` calls it as a local user (`-H 'x-dev-user: someone'` for another one).

| Path | What |
|---|---|
| `bizsnap.json` | the package: the backend, the platform permissions it asks users for (`delegated`, with the reasons people are shown), the scopes other packages may be given (`exports`), suggested roles |
| `rootstock.json` | the backend's manifest: its SQL database, its scopes and who may hold them, the permissions it may use for users (`auth.requests.delegate`) |
| `src/worker.ts` | the routes, each with the scope it needs; notifications and audit through [`@bizsnap/server-sdk`](../../packages/server-sdk) |
| `migrations/` | SQL migrations, applied in order; add a new one rather than editing an applied one (`0002_sample.sql` only adds sample rows) |
| `test/` | unit tests (`@graftweb/rootstock/testing`), with a stand-in for the platform app |

Things to keep when you change it:

- **Who the caller is comes from `ctx.principal`**, which the gateway computed: `userId`, `appId` (the app that calls), `scopes`, and the Host's `claims`. Never take a user id from the request. `claimsOf(ctx)` of `@bizsnap/server-sdk` reads the claims with their types checked. Rows a user may not see are filtered in SQL (here: `claims.orgUnits`).
- **Rules that must hold under concurrency go in the database.** A reservation is one `batch`: each line's update only matches while there is enough stock (`WHERE sku = ? AND on_hand >= ?`), and `expect` asks every statement to change one row. The first that does not rolls the whole batch back (`E_SQL`, `detail.failedExpectation.index` says which), so the route can name the short item. Reading the stock first and then writing would let two orders take the same last item. `CHECK (on_hand >= 0)` stays as the invariant for any other write.
- **Every SQL call is a round trip** to the database's Durable Object, tens of milliseconds when it is far. Read what a request needs in one `batch` (`GET /items/:sku`), with `IN (…)` rather than a query per row (a reservation's items), and let `UPDATE … RETURNING` give the row back.
- **Queries built from user input have a budget.** The search runs on `env.DB.withBudget({ rowsRead })`: one that reads more rows fails with `E_SQL_BUDGET_EXCEEDED` instead of holding up the database.
- **Retries are safe.** A reservation is keyed by the caller's `ref`: the same order reserving twice changes nothing.
- **Permissions for users are asked, not assumed.** When the user has not allowed a delegated permission yet, the platform answers `403 BIZSNAP_PERMISSION_REQUIRED`; `platform(env)` throws `PermissionRequiredError`, whose `toResponse()` passes it on to the front end, and the Shell asks the user and retries the call. So a route may ask only before it changes anything (as `/restock-request` does), or the retry repeats the change. Notifications and audit records after a change are sent with `ctx.waitUntil` and only logged when they fail; a consent asked for there would never reach the Shell, so the low-stock notification goes out as the app itself (`platform(env, { as: "app" })`, asked for in `auth.requests.app`) and names the user who made the change. Only a message the user sends on purpose (`/restock-request`) goes out for the user, awaited in the route.
- **Some refusals no dialog can fix.** `E_SCOPE_NOT_GRANTED` means the administrator's grant lacks the permission: the route answers `502 PLATFORM_FAILED` and logs it.
- **Business errors have codes of their own** (`STOCK_SHORT`, `NO_OWNER`) in Rootstock's error shape, so that front ends can show a message for each.

See the [integration guide](../../docs/guide) for identity, permissions and the platform services.
