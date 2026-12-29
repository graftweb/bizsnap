# BizSnap

A self-improving enterprise ERP platform built on [Graft](https://github.com/graftweb/graft) and [Rootstock](https://github.com/graftweb/rootstock).

The platform itself (the **Shell**) only provides users and permissions, audit and logs, notifications, the layout (top bar, sidebar), the dashboard and the Apps screen. Every business feature is a **Mini App**: a Graft front end, usually with a Rootstock backend, shipped in a **BizSnap App package** (`.bizsnap`) that an administrator installs.

Status: in development. Design: [docs/design](docs/design/README.md). For tenant administrators: [docs/admin-guide](docs/admin-guide/README.md) (Chinese).

| Path | What |
|---|---|
| [`packages/manifest`](packages/manifest) | `@bizsnap/manifest`: the `bizsnap.json` types, JSON Schema and checks; reading and writing `.bizsnap` packages |
| [`packages/sdk`](packages/sdk) | `@bizsnap/sdk`: the contracts of the methods and events the Shell offers to Mini Apps; permission names |
| [`packages/ui`](packages/ui) | `@bizsnap/ui`: design tokens, themes and components shared by the Shell and Mini Apps |
| [`apps/shell`](apps/shell) | the Shell: the Graft host page |
| [`services/host`](services/host) | the host backend: accounts, sessions, roles, tokens, the package catalog and the installer (Cloudflare Workers) |
| [`platform/`](platform/bizsnap-platform) | `bizsnap.platform`: notifications, business audit and preferences, as a Rootstock app |
| [`packages/server-sdk`](packages/server-sdk) | `@bizsnap/server-sdk`: the platform's services for Mini App backends |
| [`packages/dev`](packages/dev) | `@bizsnap/dev`: stand-ins for the Shell in Graft's simulated host, for developing Mini Apps |
| [`templates/`](templates) | Mini App templates |
| `examples/` | example packages |

## Development

```sh
npm install
npm run build
npm run typecheck
npm test
```

The whole stack on this machine (Rootstock, the host backend and the Shell, with a tenant and an administrator):

```sh
npm run dev:full            # Shell on http://localhost:5180, sign in as admin / bizsnap-admin
npm run dev:full -- --reset # start from empty data
```

It runs `rootstock serve` on port 8787, the host backend with `wrangler dev` on 8790 and the Shell with Vite on 5180 (`ROOTSTOCK_PORT`, `HOST_PORT` and `SHELL_PORT` change them). Data and generated keys stay in `.dev/`.

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Write a Mini App

Anywhere, with npm 11 or later (Node 24 ships it; with Node 22, `npx -y npm@11 install`). npm 10 fails to install the app, with an `edgesOut` error:

```sh
npx @bizsnap/cli new fullstack my-stock --id acme.stock # or app-routed, app-single, backend
cd my-stock
npm install
npm run dev      # the app in Graft's simulated host: open the "Graft dev host" address it prints
npm test         # with a backend: its unit tests
npm run build    # apps/*.graft and backends/*.rootstock
npx bizsnap pack # acme.stock-0.1.0.bizsnap
```

To work on the `@bizsnap/*` packages and an app together, create the app in this repository's `examples/` (one of its npm workspaces) with `npx bizsnap new fullstack examples/my-stock --id acme.stock` after `npm install && npm run build`, then run `npm install` at the root again, which links it.

Then install it in the whole stack: `npm run dev:full` at the root of a clone of this repository, sign in as `admin`, upload the `.bizsnap` at http://localhost:5180/admin/packages (Admin → Apps), install it and open it. A template with a backend runs `rootstock dev` on port 8787, as `dev:full` does: run one at a time, or move `dev:full` (`ROOTSTOCK_PORT=8797 npm run dev:full`).

The templates: [templates/](templates/README.md). How an app uses identity, permissions and the platform's services: the [integration guide](docs/guide/README.md).

## License

[Apache License 2.0](LICENSE)
