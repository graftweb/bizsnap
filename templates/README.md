# Mini App templates

| Template | For |
|---|---|
| [`app-routed`](app-routed) | an app with pages: React Router 8 in data mode, bound by the Shell to a path (`bizsnap.json` `routes`) |
| [`app-single`](app-single) | an app without a router: a dashboard widget, a side panel, a one-screen tool |
| [`backend`](backend) | a Rootstock backend without a front end: a service other apps call, with the scopes it exports |
| [`fullstack`](fullstack) | an app with pages and its own Rootstock backend, in one package |

The front ends are Vite + TypeScript + Tailwind CSS 4 + [`@bizsnap/ui`](../packages/ui) (the design tokens, the theme sync and the components, shadcn/ui underneath), with `@graftweb/vite-plugin` writing the Graft package. The backends are Rootstock workers with SQL migrations and unit tests. Each template is a whole BizSnap App package: `bizsnap.json` names what the build writes to `apps/` (`.graft`) and `backends/` (`.rootstock`).

## Start an app

```sh
npx @bizsnap/cli new                                     # the templates
npx @bizsnap/cli new app-routed my-orders --id acme.orders # copy one and replace its ids
```

`bizsnap new` copies the template without its build output and replaces the example ids everywhere: the package id (`example.orders` → `acme.orders`) and with it every app id (`example.orders.web` → `acme.orders.web`, in `bizsnap.json`, `public/graft.json`, `vite.config.ts`, `rootstock.json` …), the Shell path (`--route`, default `/` and the id's last part), the npm name (the directory's) and the display name (`--name`). The `@bizsnap/*` dependencies get the CLI's version.

Use npm 11 or later (Node 24 ships it; with Node 22, `npx -y npm@11 install`): npm 10 cannot resolve the peer dependencies of vitest 4 in an app of its own and fails with an `edgesOut` error. The templates say so in `engines`, and `bizsnap new` warns when it runs under an older npm. To build an app against this repository's unreleased packages instead, create it in the repository's `examples/` (an npm workspace) with the repository's own `npx bizsnap new`, and run `npm install` at the repository's root, which links it.

```sh
cd my-orders
npm install
npm run dev      # open the "Graft dev host" address it prints: the app in Graft's simulated host, with stand-ins for the Shell
npm test         # with a backend: its unit tests
npm run build    # type-check, then apps/<app id>.graft and, with a backend, backends/<app id>.rootstock
npx bizsnap pack # check and write <package id>-<version>.bizsnap, for the administrator to install
```

The templates with a backend run `rootstock dev` on port 8787, which `npm run dev:full` also uses: stop it first, or start it with `ROOTSTOCK_PORT=8797 npm run dev:full`.

`graft.dev.ts` uses [`@bizsnap/dev`](../packages/dev): the Shell's methods (`bizsnap.user`, `nav`, `ui`, `perm`, `audit`, `widget`) answer in the dev host page, and a toolbar at its bottom left switches the theme and the density.

## Rules every Mini App follows

The [design handbook](../docs/handbook) has them all; the templates already follow these:

- Only the content: the Shell draws the top bar, the sidebar, the bottom navigation, toasts and global confirmations.
- Colours only through the tokens (`bg-background`, `text-muted-foreground`, `bg-bs-success-subtle` …), never `bg-white` or colour literals: the theme and a tenant's brand colour follow.
- `base: "/"` and no router `basename`: an app is served at the root of its own origin, and the Shell maps its routes to its own URL.
- No external fonts, scripts or styles: Graft's CSP allows only the app's own origin.
- Another app's page is opened with `bizsnap.nav.open` (the app's frame cannot navigate the Shell).
- Every text through the app's translations, in the language of `app.context.locale`.
