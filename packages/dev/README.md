# @bizsnap/dev

Stand-ins for the BizSnap Shell in Graft's simulated host (`/__graft/dev` of `@graftweb/vite-plugin`), for developing Mini Apps without a Shell.

```ts
// graft.dev.ts
import { devShell } from "@bizsnap/dev";

export default devShell({
  user: { name: "Ann" },             // what bizsnap.user.me() returns
  params: { orderId: "42" },         // app.context.params
  locale: "en",                      // app.context.locale (default zh-CN)
  granted: ["app:example.crm.web:*"], // bizsnap.perm: what the app already has; request() asks for the rest
  brand: { chroma: 0.15, hue: 150 }, // a tenant brand colour to try
});
```

- Every method of the Shell's contracts (`@bizsnap/sdk`) answers: toasts appear at the top left of the dev host page, `ui.confirm` and `perm.request` use `window.confirm`, `nav.open`, `audit.log` and the `widget` methods are logged to the console.
- A toolbar at the bottom left switches the theme (system, light, dark) and the density; the choice is kept, and the app reloads with the new `context.theme`. `toolbar: false` hides it.
