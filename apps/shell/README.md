# @bizsnap/shell

The BizSnap Shell: the Graft host page. It draws the top bar, the sidebar (a drawer on phones, with a bottom
navigation), the dashboard and the Apps screen, the settings and administration pages, and binds each package route
to its Mini App. It also offers the Shell contracts of `@bizsnap/sdk` (`bizsnap.user`, `bizsnap.nav`, `bizsnap.ui`,
`bizsnap.perm`, `bizsnap.audit`, `bizsnap.widget`) to the apps, and Graft's `graft.ui.*` and `app.navigateHost`
on the same dialogs and navigation.

## Development

```sh
npm run dev -w @bizsnap/shell        # http://localhost:5180
```

By default the dev server runs against a host backend simulated in the browser (`src/api/mock.ts`), with three
accounts: `admin` / `admin` (an administrator), `demo` / `demo`, and `newbie` / `newbie` (must set a new password
first). Its catalog is made of the packages under `dev/packages`, packed to `.graft` on the fly by
`dev/packages-plugin.ts`; `dev/gateway.ts` stands in for the Rootstock gateway with a small backend for the example app.
In the browser console, `__bizsnapMock.push({ type, data })` simulates an event the host backend pushes (for example
`{ type: "notification", data: { id, title, appId, path, createdAt } }`).

## Backends, preferences and events

- Apps call their backends with `backend(app).fetch` of `@graftweb/rootstock-graft/app`: the Shell registers the host
  method `rootstock.fetch` (`src/graft/backend.ts`), gets a token for the calling app from `POST /api/rootstock-token`
  and sends the request to the gateway. A `403 BIZSNAP_PERMISSION_REQUIRED` answer opens the Shell's permission dialog;
  when the user allows something, the request is sent once more.
- Preferences (theme, language, sidebar, dashboard) and the audit entries apps report are kept in the platform app
  `bizsnap.platform` (`src/api/platform.ts`); while it cannot be reached, preferences stay in the browser.
- `GET /api/events` (`src/api/events.ts`): catalog changes resync the apps, permission changes drop tokens and reach the
  app as `bizsnap.perm.changed`, notifications show as a toast and reach their app as `bizsnap.notify.received`.
- The bell is the user's inbox in the platform app (`GET /inbox`, `POST /inbox/read`, `DELETE /inbox/{id}`): the first
  page is read at start and after a resync, pushed notifications are added on top; opening one marks it read.

## Dashboard and sidebar

- The dashboard (`src/dashboard`) is a grid of 12 columns with rows of 80 px (one column below 768 px). Each placed widget
  is its app mounted on the widget's route with isolated history, `params` `{ widget, placement, config, size }`
  (`WidgetParams` of `@bizsnap/sdk`), started when it comes near the viewport and hibernated 30 s after it left.
  Through `bizsnap.widget` it may set its frame's title and badge and open its settings.
- In edit mode widgets are added from the library, moved and resized by their handles (pointer, or arrow keys on a
  focused handle; up and down buttons on phones), and removed; *Done* saves the layout in the `dashboard` preference,
  *Reset to default* drops it, so that the defaults published for the user's roles apply again.
- A widget whose `bizsnap.json` entry has `config.schema` gets a settings form generated from that JSON Schema (the
  top-level properties of type string, number, integer, boolean or enum); the values are saved with the placement.
- Pinned shortcuts in the sidebar can be dragged to another place, moved with Alt+Shift+Up/Down, and unpinned.
- At most 8 app documents run at once (3 on phones); the least recently used ones hibernate.

## Command palette and connection

- ⌘K / Ctrl+K (on the Shell page, or forwarded by an app with `bizsnap.ui.shortcut`) and the search box open the
  command palette: the Shell's pages, the package routes and every shortcut, searched by all the words typed.
- Without the network, or with the event stream down for more than 3 s, a line under the top bar says so; loaded apps
  keep working, and the Shell resyncs once the stream is back. When the session or the catalog cannot be read at
  start, the splash page shows the error with a retry.
- Phones: *Favorites* in the bottom navigation lists the pinned shortcuts.

## Side panel, settings and theme

- `bizsnap.nav.open(target, { panel: true })` opens an app route in the side panel, over the right of the main area
  (the whole screen on phones); `bizsnap.nav.closePanel()` or the panel's close button closes it. The panel is in the
  URL (`?panel=<appId>&panel.route=<route>`, the route bound with Graft's `{ param }`), so it survives a reload and
  Back closes it. Path bindings treat `panel` and `panel.*` as the Shell's parameters.
- Settings: the profile (`PATCH /api/me`: name, time zone, language), appearance (theme, language, density, text
  size, kept in the `appearance` preference), password, and the permissions the user allowed apps.
- The theme the Shell applies to itself and sends to every app (Graft's `context.theme`) is the mode plus the
  overridable tokens of `@bizsnap/ui`: the tenant's `brandColor` as `--primary`/`--ring` with readable text on it,
  and the user's density and text size. In the mock, `localStorage["bizsnap.mock.brandColor"]` tries a colour.

| Variable | Effect |
|---|---|
| `VITE_BIZSNAP_API` | `mock` (default in development) or `http` (default in builds): the host backend at `/api` |
| `BIZSNAP_HOST_URL` | with `VITE_BIZSNAP_API=http`, the dev server proxies `/api` to this host backend |
| `VITE_GRAFT_RUNTIME` | the Graft runtime's origin template; default: the dev server's in development, `https://{app}.graftrun.top` in builds. The host backend's `GRAFT_RUNTIME_ORIGIN` must be the same |
| `VITE_GRAFT_ORIGIN_SALT` | the salt of the per-app origins |

## Tests

```sh
npm test                             # unit tests (from the repository root)
npm run e2e -w @bizsnap/shell        # end-to-end tests: desktop Chromium and a phone (Playwright)
```

The end-to-end tests start the dev server themselves and run in Chromium, Firefox, WebKit and phones (Chromium and
WebKit); `--project chromium` picks one. Install the browsers once with `npx playwright install chromium firefox webkit`.

`npm run e2e:prod -w @bizsnap/shell` checks the production build (with the in-browser backend): its apps on the public
runtime origin `https://{app}.graftrun.top` and the page's security headers as the host backend sends them
(`services/host/src/shell-headers.ts`). It needs the network; behind a TLS-intercepting proxy, set
`PW_IGNORE_HTTPS_ERRORS=1`.

## Production

- The host backend serves the build (`ASSETS`); its Worker answers `index.html` and adds the page's headers: a CSP
  (`script-src 'self'`, no inline scripts; `frame-src` the runtime only; `connect-src` the Shell and the Rootstock
  gateway; `frame-ancestors 'none'`), COOP/CORP `same-origin`, `Permissions-Policy` delegating camera, microphone,
  geolocation, fullscreen and clipboard to the runtime only, and HSTS. `public/_headers` gives `/assets/*` an immutable
  cache.
- App frames: Graft's sandbox (`allow-scripts allow-same-origin`, forms, modals, popups and downloads only when the
  app was granted them; never top navigation), `referrerpolicy="no-referrer"`, `allow` from the app's browser grants.

## Layout

| Path | What |
|---|---|
| `src/api` | the host backend's API (`http.ts`) and its in-browser stand-in (`mock.ts`) |
| `src/catalog` | the catalog indexed: routes, shortcuts, widgets; Shell paths of app routes |
| `src/graft` | the Graft host: creation, the call policy, catalog sync, the Shell contracts, the permission broker |
| `src/shell` | boot, the session gate, the Shell context, host dialogs |
| `src/layout` | top bar, sidebar, bottom navigation |
| `src/dashboard` | the dashboard: grid layout, widget frames, the widget library, settings forms from schemas |
| `src/pages` | the bound app, Apps, settings, administration, login |
