#!/usr/bin/env node
// Writes the shadcn registry of @bizsnap/ui (dist/registry/<name>.json and registry.json) from the package's
// component sources, rewriting their imports to a shadcn project's aliases. An app adds the components as source:
//   components.json: "registries": { "@bizsnap": "https://cdn.jsdelivr.net/npm/@bizsnap/ui@0/dist/registry/{name}.json" }
//   npx shadcn add @bizsnap/data-table
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "src");
const out = join(root, "dist", "registry");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

const ITEM_SCHEMA = "https://ui.shadcn.com/schema/registry-item.json";
const DESCRIPTIONS = {
  "data-table": "Sorting, paging, row selection with bulk actions, loading/empty/error states and cards on narrow screens",
  "detail-layout": "A detail page body: main column and a side column where it is wide enough",
  "empty-state": "What a page, table or widget shows when there is nothing yet",
  "filter-bar": "Search, filters (in a sheet on narrow screens) and removable chips of the filters in effect",
  "form-section": "A titled group of form fields, side by side where the form is wide enough",
  page: "The content area of a page, with the page padding and maximum width",
  "page-header": "Breadcrumbs, title, status, description and actions",
  "stat-card": "A key figure with its trend",
  "status-badge": "A status label in one of the status tones",
};

/** [file, name] of every component: the shadcn primitives in components/ui and BizSnap's in components. */
const files = [
  ...readdirSync(join(src, "components", "ui")).map((f) => [join(src, "components", "ui", f), basename(f, ".tsx")]),
  ...readdirSync(join(src, "components"))
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => [join(src, "components", f), basename(f, ".tsx")]),
  [join(src, "hooks", "use-mobile.ts"), "use-mobile"],
];

function rewrite(code) {
  const deps = new Set();
  const registryDeps = new Set(["@bizsnap/utils"]);
  const text = code.replace(/from "([^"]+)"/g, (whole, spec) => {
    if (/(^|\/)lib\/cn\.js$/.test(spec)) return 'from "@/lib/utils"';
    if (/(^|\/)hooks\/use-mobile\.js$/.test(spec)) {
      registryDeps.add("@bizsnap/use-mobile");
      return 'from "@/hooks/use-mobile"';
    }
    if (spec.startsWith(".")) {
      const name = basename(spec, ".js");
      registryDeps.add("@bizsnap/" + name);
      return 'from "@/components/ui/' + name + '"';
    }
    if (spec !== "react" && !spec.startsWith("react/")) deps.add(spec.split("/").slice(0, spec.startsWith("@") ? 2 : 1).join("/"));
    return whole;
  });
  return { text, deps, registryDeps };
}

function version(dep) {
  const v = pkg.dependencies?.[dep];
  return v ? dep + "@" + v : dep;
}

mkdirSync(out, { recursive: true });
const items = [];
for (const [file, name] of files) {
  const { text, deps, registryDeps } = rewrite(readFileSync(file, "utf8"));
  const hook = name === "use-mobile";
  if (hook) registryDeps.delete("@bizsnap/utils");
  const item = {
    $schema: ITEM_SCHEMA,
    name,
    type: hook ? "registry:hook" : "registry:ui",
    ...(DESCRIPTIONS[name] ? { description: DESCRIPTIONS[name] } : {}),
    dependencies: [...deps].sort().map(version),
    registryDependencies: [...registryDeps].sort(),
    files: [{ path: hook ? "hooks/" + name + ".ts" : "components/ui/" + name + ".tsx", type: hook ? "registry:hook" : "registry:ui", content: text }],
  };
  items.push(item);
}

const utils = readFileSync(join(src, "lib", "cn.ts"), "utf8");
items.push({
  $schema: ITEM_SCHEMA,
  name: "utils",
  type: "registry:lib",
  description: "cn(), aware of BizSnap's utilities",
  dependencies: [version("cn")],
  registryDependencies: [],
  files: [{ path: "lib/utils.ts", type: "registry:lib", content: utils }],
});

for (const item of items) writeFileSync(join(out, item.name + ".json"), JSON.stringify(item, null, 2) + "\n");
writeFileSync(
  join(out, "registry.json"),
  JSON.stringify(
    {
      $schema: "https://ui.shadcn.com/schema/registry.json",
      name: "bizsnap",
      homepage: "https://github.com/graftweb/bizsnap/tree/main/packages/ui",
      items: items.map(({ $schema, ...item }) => ({ ...item, files: item.files.map(({ content, ...f }) => f) })),
    },
    null,
    2,
  ) + "\n",
);
console.log("registry: " + items.length + " items in " + out);
