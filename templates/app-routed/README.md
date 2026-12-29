# Orders (template: app with pages)

A BizSnap Mini App with pages: a list with search, a filter and paging in the URL, a detail page and a form. The Shell binds it to `/orders` (`bizsnap.json` `routes`), so the app's route `/42` is the Shell's `/orders/42`: back and forward, reloads and copied links reach the right page.

| Path | What |
|---|---|
| `bizsnap.json` | the package: the app, the Shell path it is bound to, two shortcuts for the Apps screen |
| `public/graft.json` | the front end's Graft manifest: `routing.bindable`, the SPA fallback, the Shell methods it uses |
| `vite.config.ts` | React, Tailwind, Graft (`out`: where `bizsnap.json` expects the `.graft`; `dev.bind`: the Shell's path binding in development) |
| `graft.dev.ts` | stand-ins for the Shell in `/__graft/dev` |
| `src/main.tsx` | `GraftProvider` → `BizSnapProvider` (theme, shortcuts) → `RouterProvider` |
| `src/router.tsx` | the routes (data mode), each page a lazy chunk |
| `src/routes/` | the pages: `orders.tsx` (list), `order.tsx` (detail), `order-new.tsx` (form), `root.tsx` (layout and error page) |
| `src/shell.ts` | the Shell's methods the app calls (`Nav`, `Ui` of `@bizsnap/sdk`) |
| `src/i18n.ts` | the texts, in English and Chinese, chosen by `app.context.locale` |
| `src/data.ts` | sample data in memory; a real app keeps its data in its Rootstock backend |

Things to keep when you change it:

- State a user may want to share (search, filters, page, tab) goes in the URL (`useSearchParams`).
- Every page starts with `Page` and `PageHeader`; `PageHeader` sets the document title, which the Shell shows.
- Destructive actions ask first (`ui.confirm`, drawn by the Shell, waits for the user: call it with `timeoutMs: 0`); results show as Shell toasts (`ui.toast`).
- A form with unsaved changes blocks leaving (`useBlocker`): the Shell's back button goes through the app's history too.
