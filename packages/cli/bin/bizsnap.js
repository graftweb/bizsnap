#!/usr/bin/env node
// The bizsnap command is dist/bin.js. This file is in the repository from the start, so that npm links the command
// when it installs a fresh clone, before anything is built.
import { existsSync } from "node:fs";

const built = new URL("../dist/bin.js", import.meta.url);
if (!existsSync(built)) {
  console.error("bizsnap is not built yet: run npm run build in the repository first");
  process.exit(1);
}
await import(built.href);
