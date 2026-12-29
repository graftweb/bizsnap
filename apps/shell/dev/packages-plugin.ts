/*
 * Development only: serves the example packages under dev/packages as a catalog, the way the host backend does:
 * /__dev/catalog.json and /__dev/packages/<appId>.graft, packed from the apps' files on each request, and the
 * packages' other files (widget config schemas) under /__dev/files/<packageId>/<path>.
 */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { packDirectory } from "@graftweb/pack/node";
import type { Plugin } from "vite";

const ROOT = fileURLToPath(new URL("./packages/", import.meta.url));

interface Packed {
  catalog: unknown;
  files: Map<string, Uint8Array>;
}

const fileUrl = (id: string, path: string) => "/__dev/files/" + encodeURIComponent(id) + "/" + path.split("/").map(encodeURIComponent).join("/");

/** A file of a package directory, or undefined for paths outside it. */
export async function packageFile(url: string): Promise<Uint8Array | undefined> {
  const m = /^\/__dev\/files\/([^/?]+)\/([^?]+)$/.exec(url);
  if (!m) return undefined;
  const dir = join(ROOT, decodeURIComponent(m[1]!));
  const file = normalize(join(dir, decodeURIComponent(m[2]!)));
  if (!dir.startsWith(ROOT) || !file.startsWith(dir + sep)) return undefined;
  return readFile(file).catch(() => undefined);
}

export async function packAll(): Promise<Packed> {
  const files = new Map<string, Uint8Array>();
  const packages = [];
  for (const dir of (await readdir(ROOT, { withFileTypes: true })).filter((d) => d.isDirectory())) {
    const base = join(ROOT, dir.name);
    const manifest = JSON.parse(await readFile(join(base, "bizsnap.json"), "utf8")) as Record<string, unknown> & { id: string; version: string; apps: { id: string }[] };
    const apps = [];
    for (const app of manifest.apps) {
      const r = await packDirectory(join(base, "apps", app.id));
      if (!r.ok) throw new Error(app.id + ": " + JSON.stringify(r.issues));
      files.set(app.id + ".graft", r.bytes);
      apps.push({ appId: app.id, version: r.index.version, contentHash: r.index.contentHash, url: "/__dev/packages/" + app.id + ".graft", hasBackend: false });
    }
    // The shape of the backend's GET /api/catalog; delegated is extra, for the mock backend's permissions.
    packages.push({
      id: manifest.id,
      version: manifest.version,
      name: manifest.name,
      description: manifest.description,
      requires: manifest.requires,
      apps,
      routes: manifest.routes ?? [],
      widgets: ((manifest.widgets ?? []) as { config?: { schema: string } }[]).map((w) => ({ ...w, ...(w.config ? { configSchemaUrl: fileUrl(manifest.id, w.config.schema) } : {}) })),
      shortcuts: manifest.shortcuts ?? [],
      delegated: manifest.delegated,
    });
  }
  const revision = parseInt(createHash("sha256").update(JSON.stringify(packages)).digest("hex").slice(0, 8), 16);
  return { catalog: { revision, packages }, files };
}

export function devPackages(): Plugin {
  return {
    name: "bizsnap:dev-packages",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? "";
        if (!url.startsWith("/__dev/")) return next();
        try {
          if (url.startsWith("/__dev/files/")) {
            const bytes = await packageFile(url);
            res.statusCode = bytes ? 200 : 404;
            if (bytes) res.setHeader("content-type", "application/json");
            res.end(bytes ? Buffer.from(bytes) : undefined);
            return;
          }
          const packed = await packAll();
          if (url === "/__dev/catalog.json") {
            res.setHeader("content-type", "application/json");
            res.setHeader("cache-control", "no-store");
            res.end(JSON.stringify(packed.catalog));
            return;
          }
          const m = /^\/__dev\/packages\/([^/?]+)$/.exec(url);
          const bytes = m ? packed.files.get(decodeURIComponent(m[1]!)) : undefined;
          if (!bytes) {
            res.statusCode = 404;
            res.end();
            return;
          }
          res.setHeader("content-type", "application/zip");
          res.end(Buffer.from(bytes));
        } catch (e) {
          next(e);
        }
      });
    },
  };
}
