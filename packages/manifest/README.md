# @bizsnap/manifest

The manifest of BizSnap App packages, `bizsnap.json`: its TypeScript types, its JSON Schema (`schema/bizsnap.v1.json`), and the checks the installer runs. Also reads and writes `.bizsnap` packages.

```ts
import { checkPackage, validateManifest, pack, unpack } from "@bizsnap/manifest";

validateManifest(JSON.parse(text));          // { ok, manifest, issues } — bizsnap.json on its own
const r = await checkPackage(bytes);          // the whole package, as the host checks it on upload: each front end with @graftweb/pack, each rootstock.json
if (!r.ok) console.table(r.issues);           // [{ severity, path, code, message, hint? }]
```

A package is a ZIP:

```text
bizsnap.json
apps/<appId>.graft            front ends (Graft packages)
backends/<appId>.rootstock    backends (Rootstock packages)
source/…                      optional: source code, never loaded
assets/…                      icons, widget settings schemas
```

See the [design](../../docs/design/README.md) §3 for every field.
