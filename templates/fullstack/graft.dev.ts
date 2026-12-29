// What the simulated host at /__graft/dev offers: stand-ins for the BizSnap Shell (user, nav, toasts, confirm,
// permissions …), a toolbar to switch the theme and density, and rootstock.fetch to the backend in rootstock dev.
import { devShell } from "@bizsnap/dev";
import { rootstockProxy } from "@graftweb/rootstock-graft/host";

const shell = devShell();

rootstockProxy(
  {
    expose(name, fn) {
      shell.methods[name] = fn;
      return () => delete shell.methods[name];
    },
  },
  {
    // The tenant "dev" on rootstock dev's gateway, through the proxy in vite.config.ts.
    gateway: location.origin + "/__rootstock/dev",
    // The Shell's backend signs the user's assertion and exchanges it for a token; in development rootstock dev's
    // local host does both, for its default user.
    getToken: async ({ azp, target }) => {
      const res = await fetch("/__rootstock-host/token", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ app: target, azp }),
      });
      if (!res.ok) throw new Error("rootstock dev's local host answered " + res.status + ": is npm run dev running?");
      return res.json();
    },
  },
);

export default shell;
