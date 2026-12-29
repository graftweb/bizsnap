# Mini App templates

| Template | For |
|---|---|
| [`app-routed`](app-routed) | an app with pages: React Router 8 in data mode, bound by the Shell to a path (`bizsnap.json` `routes`) |
| [`app-single`](app-single) | an app without a router: a dashboard widget, a side panel, a one-screen tool |

Both are Vite + TypeScript + Tailwind CSS 4 + [`@bizsnap/ui`](../packages/ui) (the design tokens, the theme sync and the components, shadcn/ui underneath), with `@graftweb/vite-plugin` writing the Graft package. Each is a whole BizSnap App package: `bizsnap.json` names the front end the build writes to `apps/`.

## Start an app

Copy a template, then change the ids: the package id in `bizsnap.json` (`example.orders`), the app id in `public/graft.json`, `bizsnap.json` `apps` / `routes` / `widgets` and the `out` path in `vite.config.ts` (`example.orders.web`; an app id starts with its package id), and the package name. Outside this repository, replace the `0.0.0` versions of the `@bizsnap/*` dependencies with the published ones.

```sh
npm install
npm run dev      # open /__graft/dev: the app in Graft's simulated host, with stand-ins for the Shell
npm run build    # type-check, then dist/ and apps/<app id>.graft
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
