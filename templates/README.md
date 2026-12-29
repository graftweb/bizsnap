# Mini App templates

| Template | For |
|---|---|
| [`app-routed`](app-routed) | an app with pages: React Router 8 in data mode, bound by the Shell to a path (`bizsnap.json` `routes`) |
| [`app-single`](app-single) | an app without a router: a dashboard widget, a side panel, a one-screen tool |
| [`backend`](backend) | a Rootstock backend without a front end: a service other apps call, with the scopes it exports |
| [`fullstack`](fullstack) | an app with pages and its own Rootstock backend, in one package |

The front ends are Vite + TypeScript + Tailwind CSS 4 + [`@bizsnap/ui`](../packages/ui) (the design tokens, the theme sync and the components, shadcn/ui underneath), with `@graftweb/vite-plugin` writing the Graft package. The backends are Rootstock workers with SQL migrations and unit tests. Each template is a whole BizSnap App package: `bizsnap.json` names what the build writes to `apps/` (`.graft`) and `backends/` (`.rootstock`).

## Start an app

Copy a template, then change the ids: the package id in `bizsnap.json` (`example.orders`), the app id in `public/graft.json`, `bizsnap.json` `apps` / `routes` / `widgets` and the `out` path in `vite.config.ts` (`example.orders.web`; an app id starts with its package id), and the package name. With a backend, the app id is also in `rootstock.json`, `rootstock-env.d.ts` and the `.rootstock` path (`package.json` `build` or `vite.config.ts`). Outside this repository, replace the `0.0.0` versions of the `@bizsnap/*` dependencies with the published ones.

```sh
npm install
npm run dev      # open /__graft/dev: the app in Graft's simulated host, with stand-ins for the Shell
npm test         # with a backend: its unit tests
npm run build    # type-check, then apps/<app id>.graft and, with a backend, backends/<app id>.rootstock
npx bizsnap pack # check and write <package id>-<version>.bizsnap, for the administrator to install
```

`graft.dev.ts` uses [`@bizsnap/dev`](../packages/dev): the Shell's methods (`bizsnap.user`, `nav`, `ui`, `perm`, `audit`, `widget`) answer in the dev host page, and a toolbar at its bottom left switches the theme and the density.

## Rules every Mini App follows

The [design handbook](../docs/handbook) has them all; the templates already follow these:

- Only the content: the Shell draws the top bar, the sidebar, the bottom navigation, toasts and global confirmations.
- Colours only through the tokens (`bg-background`, `text-muted-foreground`, `bg-bs-success-subtle` …), never `bg-white` or colour literals: the theme and a tenant's brand colour follow.
- `base: "/"` and no router `basename`: an app is served at the root of its own origin, and the Shell maps its routes to its own URL.
- No external fonts, scripts or styles: Graft's CSP allows only the app's own origin.
- Another app's page is opened with `bizsnap.nav.open` (the app's frame cannot navigate the Shell).
- Every text through the app's translations, in the language of `app.context.locale`.
