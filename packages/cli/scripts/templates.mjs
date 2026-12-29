#!/usr/bin/env node
// Copies the repository's templates into the package (templates/), without what their builds and tools write,
// so that the published bizsnap new has them.
import { cpSync, existsSync, rmSync } from "node:fs";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";

const from = fileURLToPath(new URL("../../../templates/", import.meta.url));
const to = fileURLToPath(new URL("../templates/", import.meta.url));
const skipped = /(^|\/)(node_modules|\.rootstock|\.wrangler)(\/|$)|^[^/]+\/(dist|apps|backends)(\/|$)|\.(bizsnap|graft|rootstock|tsbuildinfo)$|(^|\/)\.dev\.vars$/;

if (!existsSync(from)) process.exit(0);
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true, filter: (src) => !skipped.test(relative(from, src).split("\\").join("/")) });
