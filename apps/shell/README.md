# @bizsnap/shell

The BizSnap Shell: the Graft host page. It draws the top bar, the sidebar (a drawer on phones, with a bottom
navigation), the dashboard and the Apps screen, the settings and administration pages, and binds each package route
to its Mini App. It also offers the Shell contracts of `@bizsnap/sdk` (`bizsnap.user`, `bizsnap.nav`, `bizsnap.ui`,
`bizsnap.perm`, `bizsnap.audit`, `bizsnap.widget`) to the apps.

## Development

```sh
npm run dev -w @bizsnap/shell        # http://localhost:5180
```

By default the dev server runs against a host backend simulated in the browser (`src/api/mock.ts`), with two
accounts: `admin` / `admin` (an administrator) and `demo` / `demo`. Its catalog is made of the packages under
`dev/packages`, packed to `.graft` on the fly by `dev/packages-plugin.ts`.

| Variable | Effect |
|---|---|
| `VITE_BIZSNAP_API` | `mock` (default in development) or `http` (default in builds): the host backend at `/api` |
| `BIZSNAP_HOST_URL` | with `VITE_BIZSNAP_API=http`, the dev server proxies `/api` to this host backend |
| `VITE_GRAFT_RUNTIME` | the origin of the Graft runtime, when it is not served by this origin |
| `VITE_GRAFT_ORIGIN_SALT` | the salt of the per-app origins |

## Tests

```sh
npm test                             # unit tests (from the repository root)
npm run e2e -w @bizsnap/shell        # end-to-end tests: desktop Chromium and a phone (Playwright)
```

The end-to-end tests start the dev server themselves. Install the browser once with `npx playwright install chromium`.

## Layout

| Path | What |
|---|---|
| `src/api` | the host backend's API (`http.ts`) and its in-browser stand-in (`mock.ts`) |
| `src/catalog` | the catalog indexed: routes, shortcuts, widgets; Shell paths of app routes |
| `src/graft` | the Graft host: creation, the call policy, catalog sync, the Shell contracts, the permission broker |
| `src/shell` | boot, the session gate, the Shell context, host dialogs |
| `src/layout` | top bar, sidebar, bottom navigation |
| `src/pages` | the bound app, dashboard, Apps, settings, administration, login |
