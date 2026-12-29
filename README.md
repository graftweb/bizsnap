# BizSnap

A self-improving enterprise ERP platform built on [Graft](https://github.com/graftweb/graft) and [Rootstock](https://github.com/graftweb/rootstock).

The platform itself (the **Shell**) only provides users and permissions, audit and logs, notifications, the layout (top bar, sidebar), the dashboard and the Apps screen. Every business feature is a **Mini App**: a Graft front end, usually with a Rootstock backend, shipped in a **BizSnap App package** (`.bizsnap`) that an administrator installs.

Status: in development. Design: [docs/design](docs/design/README.md).

| Path | What |
|---|---|
| [`packages/manifest`](packages/manifest) | `@bizsnap/manifest`: the `bizsnap.json` types, JSON Schema and checks; reading and writing `.bizsnap` packages |
| [`packages/sdk`](packages/sdk) | `@bizsnap/sdk`: the contracts of the methods and events the Shell offers to Mini Apps; permission names |
| [`packages/ui`](packages/ui) | `@bizsnap/ui`: design tokens, themes and components shared by the Shell and Mini Apps |
| [`apps/shell`](apps/shell) | the Shell: the Graft host page |
| `services/host` | the host backend: accounts, sessions, roles, tokens, the package catalog and the installer (Cloudflare Workers) |
| `platform/` | `bizsnap.platform`: notifications, business audit and preferences, as a Rootstock app |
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

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Apache License 2.0](LICENSE)
