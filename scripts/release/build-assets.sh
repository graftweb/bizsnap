#!/bin/sh
# A release's assets: every published package as an npm tarball, release.json and SHA256SUMS, after the build, the
# type check, the unit tests and a trial app made from the tarballs (consumer.mjs).
# Usage: scripts/release/build-assets.sh <version> <out dir>
# It rewrites the versions of the checkout (version.mjs): run it on a release's checkout, not on a working tree.
set -eu
version="${1:?usage: build-assets.sh <version> <out dir>}"
version="${version#v}"
out="${2:?usage: build-assets.sh <version> <out dir>}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"

node scripts/release/version.mjs "$version"
npm install --no-audit --no-fund
npm run build
npm run typecheck
npm test

mkdir -p "$out"
out="$(cd "$out" && pwd)"
dirs="$(node -e 'import("./scripts/release/packages.mjs").then(m => console.log(m.PACKAGES.map(p => p.dir).join(" ")))')"
for d in $dirs; do
  # npm takes a package's LICENSE from its own directory only.
  cp LICENSE "packages/$d/LICENSE"
  (cd "packages/$d" && npm pack --pack-destination "$out" >/dev/null)
  rm "packages/$d/LICENSE"
done
for f in "$out"/bizsnap-*-"$version".tgz; do
  tar -tzf "$f" | grep -qx package/LICENSE || { echo "no LICENSE in $f"; exit 1; }
done
tar -tzf "$out/bizsnap-manifest-$version.tgz" | grep -qx package/schema/bizsnap.v1.json || { echo "no schema/bizsnap.v1.json in @bizsnap/manifest"; exit 1; }
tar -tzf "$out/bizsnap-cli-$version.tgz" | grep -qx package/templates/fullstack/bizsnap.json || { echo "no templates in @bizsnap/cli"; exit 1; }
tar -tzf "$out/bizsnap-cli-$version.tgz" | grep -qx package/bin/bizsnap.js || { echo "no bin/bizsnap.js in @bizsnap/cli"; exit 1; }

node scripts/release/consumer.mjs "$version" "$out"

node -e '
  const fs = require("node:fs");
  const [out, version] = process.argv.slice(1);
  const files = fs.readdirSync(out).filter((f) => f.endsWith(".tgz")).sort();
  fs.writeFileSync(out + "/release.json", JSON.stringify({ version, commit: process.env.GITHUB_SHA ?? null, files }, null, 2) + "\n");
' "$out" "$version"
# sha256sum is GNU coreutils; macOS has shasum, with the same output.
if command -v sha256sum >/dev/null; then sum="sha256sum"; else sum="shasum -a 256"; fi
(cd "$out" && $sum *.tgz release.json > SHA256SUMS)
ls -l "$out"
