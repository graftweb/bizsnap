# Inventory (template: front end and backend)

A BizSnap App package with both halves of one app, `example.inventory.web`: pages (React Router 8, `@bizsnap/ui`) and a [Rootstock](https://github.com/graftweb/rootstock) backend. The front end and the backend share the app id. The Shell binds the app to `/inventory` (`bizsnap.json` `routes`).

```sh
npm install
npm run dev      # rootstock dev (the backend, redeployed on every change) and Vite: open /__graft/dev
npm test         # the backend's unit tests
npm run build    # type-check both halves, then apps/example.inventory.web.graft and backends/example.inventory.web.rootstock
npx bizsnap pack # check and write example.inventory-0.1.0.bizsnap, for the administrator to install
```

`rootstock dev` uses ports 8787 and 8788; if they are taken, pass it `--port` and `--host-port` in the `dev` script and change them in `vite.config.ts` too. It runs only this app: calls to the platform app (notifications, audit) fail there and are logged.

| Path | What |
|---|---|
| `bizsnap.json` | the package: the app with its `.graft` and `.rootstock`, the Shell path, a shortcut, the platform permissions it asks users for (`delegated`), suggested roles |
| `public/graft.json` | the front end's manifest: `routing.bindable`, the Shell methods and `rootstock.fetch` it uses |
| `vite.config.ts` | React, Tailwind, Graft and Rootstock: `vite build` writes both halves where `bizsnap.json` expects them |
| `graft.dev.ts` | the simulated host: stand-ins for the Shell (`@bizsnap/dev`), and `rootstock.fetch` to rootstock dev (`rootstockProxy`) |
| `src/api.ts` | the backend's routes for the pages, through the Shell (`backend(app)`): the app holds no credential |
| `src/routes/` | `items.tsx` (list with search), `item.tsx` (detail, movements, a correction dialog, a restock request) |
| `server/rootstock.json` | the backend's manifest: its SQL database, its scopes, the permissions it may use for users |
| `server/src/worker.ts` | the routes; claims, notifications and audit through [`@bizsnap/server-sdk`](../../packages/server-sdk) |
| `server/migrations/` | SQL migrations; `0002_sample.sql` only adds sample rows |
| `server/test/` | unit tests (`@graftweb/rootstock/testing`), with a stand-in for the platform app |

Things to keep when you change it:

- The front end never decides who the user is or what they may do: the backend reads `ctx.principal` and filters in SQL; the pages only show what it answers.
- Errors the user can do something about have codes (`STOCK_SHORT`, `NO_OWNER`); the pages turn them into messages (`ApiError.code`), as Shell toasts.
- A call that may need the user's permission (`requestRestock`) waits without a timeout: the Shell may ask the user first, then retries it. Such a route must not change anything before it asks.
- A correction is one `batch` that expects its update to change one row: the update only matches while the stock stays at zero or above, so a short one writes nothing and answers `STOCK_SHORT`. The item page reads the item and its movements in one batch, and the search runs within a budget of rows read (`withBudget`).
- The rules of the [backend template](../backend) and the [app-routed template](../app-routed) apply to each half.
