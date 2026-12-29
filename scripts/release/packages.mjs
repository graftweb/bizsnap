// The npm packages a release publishes (packages/<dir>), in dependency order: a package comes after the ones it
// depends on. Every other workspace is private.
export const PACKAGES = [
  { dir: "manifest", name: "@bizsnap/manifest" },
  { dir: "sdk", name: "@bizsnap/sdk" },
  { dir: "ui", name: "@bizsnap/ui" },
  { dir: "server-sdk", name: "@bizsnap/server-sdk" },
  { dir: "dev", name: "@bizsnap/dev" },
  { dir: "cli", name: "@bizsnap/cli" },
];

/** npm's name for a package's tarball: @bizsnap/ui 0.1.0 is bizsnap-ui-0.1.0.tgz. */
export const tarball = (name, version) => name.replace(/^@/, "").replace("/", "-") + "-" + version + ".tgz";
