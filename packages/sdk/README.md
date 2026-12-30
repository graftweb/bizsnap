# @bizsnap/sdk

The methods and events the BizSnap Shell offers to Mini Apps, as [Graft](https://github.com/graftweb/graft) contracts, and helpers for BizSnap permission names.

```ts
import { Nav, Perm, Ui } from "@bizsnap/sdk";

const nav = app.remote("host", Nav);
await nav.open({ path: "/crm/deals/42" });

const perm = app.remote("host", Perm);
const { granted } = await perm.request(["host:users.read"], { reason: "Pick an owner" });

await app.remote("host", Ui).toast({ title: "Saved", level: "success" });
```

| Contract | Methods and events |
|---|---|
| `User` (`bizsnap.user`) | `me()` |
| `Nav` (`bizsnap.nav`) | `open(target, options?)` (`{ replace, newTab, panel }`), `hrefFor(target)`, `closePanel()` |
| `Ui` (`bizsnap.ui`) | `toast(options)`, `confirm(options)`, `shortcut(key)` |
| `Perm` (`bizsnap.perm`) | `check(permissions)`, `request(permissions, { reason })`; event `changed` |
| `Notify` (`bizsnap.notify`) | event `received` |
| `Audit` (`bizsnap.audit`) | `log(entry)` |
| `Widget` (`bizsnap.widget`) | `setTitle(title)`, `setBadge(badge)`, `openSettings()` |

The Shell also offers Graft's standard host features, for apps written for any Graft host: `graft.ui.*` (`toast`, `confirm`, `prompt`, `shortcut`; `hostUi(app)` and `forwardShortcuts` of `@graftweb/app/ui`) and `app.navigateHost(to, { newTab, replace })`. They lead to the same toasts, dialogs, shortcuts and navigation as `bizsnap.ui` and `bizsnap.nav`, with the same limits; a BizSnap app may use either.

A backend that needs a permission the user has not allowed yet answers `403` with `permissionRequired([...])`; the Shell asks the user and retries once.
