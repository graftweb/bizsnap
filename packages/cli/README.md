# @bizsnap/cli

The `bizsnap` command.

```sh
npx bizsnap new <template> <dir> [--id <package id>] [--name <name>] [--route <path>]  # an app from a template
npx bizsnap check [dir | file.bizsnap]   # the checks the installer runs
npx bizsnap pack [dir] [-o out.bizsnap]  # check, then write <id>-<version>.bizsnap
```

A package directory holds `bizsnap.json`, the built front ends (`.graft`) and backends (`.rootstock`) at the paths it names, and `assets/`, which is included whole. Build the apps first (`vite build` with `@graftweb/vite-plugin`, `rootstock build`).

`bizsnap new` without arguments lists the templates (`app-routed`, `app-single`, `backend`, `fullstack`, from the repository's [`templates/`](../../templates), copied into the package when it is built). It replaces the template's package id, app ids, Shell path, npm name and display name; the id defaults to one made from the directory name.
