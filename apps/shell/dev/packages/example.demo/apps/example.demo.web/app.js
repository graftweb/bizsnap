// A small bindable app with its own History API router. It uses the Graft SDK the runtime origin serves to call
// the BizSnap Shell (bizsnap.ui, bizsnap.nav, bizsnap.perm, and Graft's graft.ui and navigateHost) and follows the
// Shell's theme.
import { connect } from "/__graft/sdk/app.js";

const view = document.getElementById("view");
let app = null;

function applyTheme(ctx) {
  const dark = ctx?.theme?.mode === "dark";
  document.documentElement.classList.toggle("dark", dark);
}

// Graft mirrors the title the app reports with setTitle (not document.title by itself).
function setTitle(title) {
  document.title = title;
  app?.setTitle(title);
}

function link(href, text) {
  return '<a href="' + href + '" data-link>' + text + "</a>";
}

function render() {
  const path = location.pathname;
  let m;
  if (path.startsWith("/widgets/summary")) {
    // A widget gets its placement's settings in the context's params.
    const config = app?.context.params?.config ?? {};
    const label = typeof config.label === "string" && config.label ? config.label : "Items";
    const count = Number.isInteger(config.count) ? config.count : 3;
    view.className = "widget";
    view.innerHTML = '<span class="muted" data-testid="widget-label"></span><strong data-testid="widget-count"></strong>';
    view.querySelector("[data-testid=widget-label]").textContent = label;
    view.querySelector("[data-testid=widget-count]").textContent = String(count);
    app?.call("host", "bizsnap.widget.setBadge", config.badge ? String(count) : null).catch(() => {});
    return;
  }
  view.className = "";
  if ((m = /^\/items\/(\d+)$/.exec(path))) {
    setTitle("Item " + m[1]);
    view.innerHTML =
      '<h1 data-testid="title">Item ' + m[1] + "</h1>" +
      "<p>" + link("/", "Back to the list") + "</p>" +
      '<p><button id="toast">Toast</button><button id="confirm">Confirm</button>' +
      '<button id="nav">Shell settings</button><button id="perm">Ask permission</button>' +
      '<button id="hello">Call backend</button><button id="notify">Notify me</button>' +
      '<button id="panel">Open item 3 in the panel</button><button id="close-panel">Close the panel</button></p>' +
      // Graft's standard host features, which the Shell offers too.
      '<p><button id="graft-prompt">Rename (graft.ui)</button><button id="graft-nav">Settings (navigateHost)</button></p>' +
      '<p id="out" class="muted"></p>';
    const out = document.getElementById("out");
    const call = (name, ...args) => (app ? app.call("host", name, ...args) : Promise.reject(new Error("not in a host")));
    const show = (p) => p.then((v) => (out.textContent = JSON.stringify(v ?? null)), (e) => (out.textContent = e.code + ": " + e.message));
    document.getElementById("toast").onclick = () => show(call("bizsnap.ui.toast", { title: "Saved item " + m[1], level: "success" }));
    document.getElementById("confirm").onclick = () => show(call("bizsnap.ui.confirm", { title: "Delete item " + m[1] + "?", destructive: true }));
    document.getElementById("nav").onclick = () => show(call("bizsnap.nav.open", { path: "/settings" }));
    document.getElementById("panel").onclick = () => show(call("bizsnap.nav.open", { app: "example.demo.web", route: "/items/3" }, { panel: true }));
    document.getElementById("close-panel").onclick = () => show(call("bizsnap.nav.closePanel"));
    document.getElementById("graft-prompt").onclick = () =>
      show(app.with({ timeoutMs: 0 }).call("host", "graft.ui.prompt", "New name", { title: "Rename item " + m[1], defaultValue: "Item " + m[1] }));
    document.getElementById("graft-nav").onclick = () => show(app.navigateHost("/settings"));
    document.getElementById("perm").onclick = () =>
      show(app.with({ timeoutMs: 0 }).call("host", "bizsnap.perm.request", ["app:bizsnap.platform:notify.send"], { reason: "To tell you about item " + m[1] }));
    // The backend through the Shell (rootstock.fetch), as backend(app).fetch of @graftweb/rootstock-graft/app does.
    const backend = (method, path) =>
      app
        .with({ timeoutMs: 0 })
        .call("host", "rootstock.fetch", { method, path, headers: [["content-type", "application/json"]], body: method === "GET" ? undefined : "{}" })
        .then(async (r) => {
          const text = await new Response(r.body).text();
          return { status: r.status, body: text ? JSON.parse(text) : null };
        });
    document.getElementById("hello").onclick = () => show(backend("GET", "/hello"));
    document.getElementById("notify").onclick = () => show(backend("POST", "/notify"));
    return;
  }
  setTitle("Demo");
  view.innerHTML =
    '<h1 data-testid="title">Items</h1><ul>' +
    [1, 2, 3].map((i) => "<li>" + link("/items/" + i, "Item " + i) + "</li>").join("") +
    "</ul>";
}

document.addEventListener("click", (e) => {
  const a = e.target.closest?.("a[data-link]");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  history.pushState(null, "", a.getAttribute("href"));
  render();
});
addEventListener("popstate", render);

render();
try {
  app = await connect();
  app.setTitle(document.title);
  applyTheme(app.context);
  app.onContext((ctx) => {
    applyTheme(ctx);
    if (location.pathname.startsWith("/widgets/")) render();
  });
  render();
  app.ready();
} catch (e) {
  console.warn("demo: not connected to a host", e);
}
