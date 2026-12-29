# @bizsnap/cli

The `bizsnap` command.

```sh
npx bizsnap check [dir | file.bizsnap]   # the checks the installer runs
npx bizsnap pack [dir] [-o out.bizsnap]  # check, then write <id>-<version>.bizsnap
```

A package directory holds `bizsnap.json`, the built front ends (`.graft`) and backends (`.rootstock`) at the paths it names, and `assets/`, which is included whole. Build the apps first (`vite build` with `@graftweb/vite-plugin`, `rootstock build`).
